// Camera part of the live viewer, the only part that runs as root. Sends each depth and infrared pair, newest first
// come, to the viewer's Unix socket. Writes no files and has no firmware path.
//   bolt_stream <socket> [fps]                      from the camera
//   bolt_stream <socket> [fps] --replay <seconds> <pair file>...   from saved pairs (depth, then infrared), no camera
#include <libobsensor/ObSensor.hpp>
#include <atomic>
#include <chrono>
#include <condition_variable>
#include <csignal>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <fstream>
#include <iostream>
#include <mutex>
#include <string>
#include <sys/socket.h>
#include <sys/un.h>
#include <thread>
#include <unistd.h>
#include <vector>

typedef std::chrono::steady_clock Clock;
static const uint32_t W = 640, H = 576;
static const size_t   PLANE = size_t(W) * H * 2;
static const int      MAX_MINUTES = 30, NO_VIEWER_SECONDS = 60, NO_FRAME_SECONDS = 10;

struct Header {  // 32 bytes, little-endian; viewer.swift reads the same
    char     magic[4];
    uint32_t width, height, frame, dropped, fps;
    double   time;  // seconds since 1970
};
static_assert(sizeof(Header) == 32, "header size");

static std::atomic<bool> stopping(false);
static void onSignal(int) { stopping = true; }

/// Holds only the newest pair. The camera side never waits for the viewer: an unsent pair is replaced.
class Sender {
public:
    Sender(const std::string &path, uint32_t fps) : path_(path), fps_(fps), lastSent_(Clock::now()), thread_([this] { run(); }) {}
    ~Sender() {
        { std::lock_guard<std::mutex> l(m_); done_ = true; }
        cv_.notify_all();
        thread_.join();
    }
    void put(const void *depth, const void *ir, uint32_t frame) {
        {
            std::lock_guard<std::mutex> l(m_);
            if(full_) dropped_++;
            next_.resize(sizeof(Header) + 2 * PLANE);
            Header h = { { 'B', 'O', 'L', 'T' }, W, H, frame, dropped_, fps_, std::chrono::duration<double>(std::chrono::system_clock::now().time_since_epoch()).count() };
            std::memcpy(next_.data(), &h, sizeof h);
            std::memcpy(next_.data() + sizeof h, depth, PLANE);
            std::memcpy(next_.data() + sizeof h + PLANE, ir, PLANE);
            full_ = true;
        }
        cv_.notify_one();
    }
    double secondsWithoutViewer() const { return std::chrono::duration<double>(Clock::now() - lastSent_.load()).count(); }
    /// The viewer was there and has ended (not: is slow), and no other came within a second.
    bool viewerEnded() const { return ended_ && secondsWithoutViewer() > 1; }
    uint32_t sent() const { return sent_; }
    uint32_t dropped() { std::lock_guard<std::mutex> l(m_); return dropped_; }

private:
    bool open() {
        int s = socket(AF_UNIX, SOCK_STREAM, 0);
        if(s < 0) return false;
        int     on = 1, room = 1 << 20;
        timeval limit = { 1, 0 };
        setsockopt(s, SOL_SOCKET, SO_NOSIGPIPE, &on, sizeof on);
        setsockopt(s, SOL_SOCKET, SO_SNDBUF, &room, sizeof room);
        setsockopt(s, SOL_SOCKET, SO_SNDTIMEO, &limit, sizeof limit);
        sockaddr_un a;
        std::memset(&a, 0, sizeof a);
        a.sun_family = AF_UNIX;
        std::strncpy(a.sun_path, path_.c_str(), sizeof(a.sun_path) - 1);
        if(connect(s, reinterpret_cast<sockaddr *>(&a), sizeof a) != 0) { ::close(s); return false; }
        fd_ = s;
        ended_ = false;
        std::cout << "viewer connected" << std::endl;
        return true;
    }
    void run() {
        std::vector<char> now;
        while(true) {
            {
                std::unique_lock<std::mutex> l(m_);
                cv_.wait(l, [this] { return full_ || done_; });
                if(done_) break;
                now.swap(next_);
                full_ = false;
            }
            if(fd_ < 0 && !open()) { std::this_thread::sleep_for(std::chrono::milliseconds(200)); continue; }
            size_t at = 0;
            while(at < now.size()) {
                ssize_t n = ::send(fd_, now.data() + at, now.size() - at, 0);
                if(n <= 0) { if(errno == EPIPE || errno == ECONNRESET || errno == ENOTCONN) ended_ = true; ::close(fd_); fd_ = -1; std::cout << "viewer gone, trying again" << std::endl; break; }
                at += size_t(n);
            }
            if(at == now.size()) { sent_++; lastSent_ = Clock::now(); }
        }
        if(fd_ >= 0) ::close(fd_);
    }
    std::string                    path_;
    uint32_t                       fps_, dropped_ = 0;
    std::atomic<uint32_t>          sent_{ 0 };
    std::atomic<Clock::time_point> lastSent_;
    std::atomic<bool>              ended_{ false };
    int                            fd_ = -1;
    std::mutex                     m_;
    std::condition_variable        cv_;
    std::vector<char>              next_;
    bool                           full_ = false, done_ = false;
    std::thread                    thread_;
};

static int replay(Sender &out, int fps, int seconds, char **files, int count) {
    std::vector<std::vector<char>> pairs;
    for(int i = 0; i < count; i++) {
        std::ifstream     f(files[i], std::ios::binary);
        std::vector<char> b((std::istreambuf_iterator<char>(f)), std::istreambuf_iterator<char>());
        if(b.size() != 2 * PLANE) { std::cerr << files[i] << ": not a pair file" << std::endl; return 1; }
        pairs.push_back(b);
    }
    if(pairs.empty()) return 1;
    auto start = Clock::now();
    for(uint32_t n = 0; !stopping && !out.viewerEnded() && n < uint32_t(seconds * fps); n++) {
        const auto &p = pairs[(n / 15) % pairs.size()];  // each pair for 15 frames
        out.put(p.data(), p.data() + PLANE, n);
        std::this_thread::sleep_until(start + std::chrono::microseconds(int64_t(n + 1) * 1000000 / fps));
    }
    return 0;
}

static int camera(Sender &out, int fps) {
    ob::Context::setLoggerToFile(OB_LOG_SEVERITY_OFF, "");
    ob::Context::setLoggerToConsole(OB_LOG_SEVERITY_WARN);
    ob::Context context;
    auto        list = context.queryDeviceList();
    if(list->getCount() == 0) { std::cerr << "No Femto Bolt found. Check the cable and the power." << std::endl; return 2; }
    auto device = list->getDevice(0);
    std::cout << device->getDeviceInfo()->getName() << ", " << device->getDeviceInfo()->getConnectionType() << ". Ctrl+C stops it." << std::endl;
    ob::Pipeline pipe(device);
    auto         config = std::make_shared<ob::Config>();
    config->enableVideoStream(OB_STREAM_DEPTH, W, H, fps, OB_FORMAT_Y16);
    config->enableVideoStream(OB_STREAM_IR, W, H, fps, OB_FORMAT_Y16);
    pipe.start(config);

    int      result = 0;
    uint32_t n = 0;
    auto     start = Clock::now(), last = start, said = start;
    while(!stopping) {
        auto set = pipe.waitForFrameset(200);
        auto now = Clock::now();
        auto depth = set ? set->getFrame(OB_FRAME_DEPTH) : nullptr;
        auto ir    = set ? set->getFrame(OB_FRAME_IR) : nullptr;
        if(depth && ir && depth->getDataSize() >= PLANE && ir->getDataSize() >= PLANE) {
            out.put(depth->getData(), ir->getData(), n++);
            last = now;
        }
        if(now - said > std::chrono::seconds(10)) {
            std::cout << n << " frames, " << out.sent() << " sent, " << out.dropped() << " dropped" << std::endl;
            said = now;
        }
        if(now - last > std::chrono::seconds(NO_FRAME_SECONDS)) { std::cerr << "The camera sends no pictures any more." << std::endl; result = 3; break; }
        if(out.viewerEnded()) { std::cout << "The camera window was closed, stopping." << std::endl; break; }
        if(out.secondsWithoutViewer() > NO_VIEWER_SECONDS) { std::cout << "No viewer for a minute, stopping." << std::endl; break; }
        if(now - start > std::chrono::minutes(MAX_MINUTES)) { std::cout << MAX_MINUTES << " minutes are over, stopping." << std::endl; break; }
    }
    pipe.stop();
    return result;
}

int main(int argc, char **argv) try {
    if(argc < 2 || std::strlen(argv[1]) >= sizeof(sockaddr_un::sun_path)) { std::cerr << "bolt_stream <socket> [fps] [--replay <seconds> <pair file>...]" << std::endl; return 1; }
    unsetenv("BOLT_DUMP_DIR");  // the depth library saves raw frames when this is set
    signal(SIGINT, onSignal);
    signal(SIGTERM, onSignal);
    signal(SIGHUP, onSignal);
    signal(SIGPIPE, SIG_IGN);
    int fps = argc > 2 ? std::atoi(argv[2]) : 30;
    if(fps != 5 && fps != 15 && fps != 25 && fps != 30) { std::cerr << "fps: 5, 15, 25 or 30" << std::endl; return 1; }
    int result;
    {
        Sender out(argv[1], uint32_t(fps));
        result = argc > 5 && std::string(argv[3]) == "--replay" ? replay(out, fps, std::atoi(argv[4]), argv + 5, argc - 5) : camera(out, fps);
        std::cout << "stopped: " << out.sent() << " sent, " << out.dropped() << " dropped" << std::endl;
    }
    return result;
}
catch(ob::Error &e) {
    std::cerr << "FAILED in " << e.getFunction() << ": " << e.what() << std::endl;
    return 1;
}
