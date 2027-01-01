// Femto Bolt first test: opens the camera, streams depth and infrared for a few seconds, saves the last pictures
// as PGM and prints what arrived. Never writes to the camera's flash and has no firmware path.
//   bolt_capture <out dir> [fps 5|15|25|30] [seconds] [width height]
#include <libobsensor/ObSensor.hpp>
#include <chrono>
#include <cstdint>
#include <cstdlib>
#include <fstream>
#include <iostream>
#include <string>
#include <vector>

static void savePgm(const std::string &path, const std::shared_ptr<ob::Frame> &frame) {
    auto     video = frame->as<ob::VideoFrame>();
    uint32_t w = video->getWidth(), h = video->getHeight();
    if(video->getDataSize() < size_t(w) * h * 2) {
        std::cout << "  " << path << ": frame too small, " << video->getDataSize() << " bytes\n";
        return;
    }
    const uint16_t      *px = reinterpret_cast<const uint16_t *>(video->getData());
    std::vector<uint8_t> out(size_t(w) * h * 2);
    size_t               filled = 0;
    uint32_t             top    = 0;
    for(size_t i = 0; i < size_t(w) * h; i++) {
        out[2 * i]     = uint8_t(px[i] >> 8);
        out[2 * i + 1] = uint8_t(px[i] & 255);
        filled += px[i] > 0;
        top = px[i] > top ? px[i] : top;
    }
    std::ofstream f(path, std::ios::binary);
    f << "P5\n" << w << " " << h << "\n65535\n";
    f.write(reinterpret_cast<const char *>(out.data()), std::streamsize(out.size()));
    std::cout << "  " << path << ": " << w << "x" << h << ", " << (100 * filled / (size_t(w) * h)) << " % filled, highest " << top << "\n";
}

int main(int argc, char **argv) try {
    std::string dir     = argc > 1 ? argv[1] : ".";
    int         fps     = argc > 2 ? std::atoi(argv[2]) : 5;
    int         seconds = argc > 3 ? std::atoi(argv[3]) : 6;
    int         w       = argc > 5 ? std::atoi(argv[4]) : 640;
    int         h       = argc > 5 ? std::atoi(argv[5]) : 576;

    ob::Context::setLoggerToConsole(OB_LOG_SEVERITY_INFO);
    ob::Context context;
    auto        list = context.queryDeviceList();
    std::cout << "cameras found: " << list->getCount() << std::endl;
    if(list->getCount() == 0) {
        return 2;
    }
    auto device = list->getDevice(0);
    auto info   = device->getDeviceInfo();
    std::cout << info->getName() << ", firmware " << info->getFirmwareVersion() << ", " << info->getConnectionType() << std::endl;

    auto sensors = device->getSensorList();
    for(uint32_t i = 0; i < sensors->getCount(); i++) {
        std::cout << "  sensor " << sensors->getSensorType(i) << std::endl;
    }

    ob::Pipeline pipe(device);
    auto         config = std::make_shared<ob::Config>();
    config->enableVideoStream(OB_STREAM_DEPTH, w, h, fps, OB_FORMAT_Y16);
    config->enableVideoStream(OB_STREAM_IR, w, h, fps, OB_FORMAT_Y16);
    pipe.start(config);

    std::shared_ptr<ob::Frame> depth, ir;
    int                        depthCount = 0, irCount = 0;
    auto                       start = std::chrono::steady_clock::now();
    while(std::chrono::steady_clock::now() - start < std::chrono::seconds(seconds)) {
        auto set = pipe.waitForFrameset(500);
        if(!set) {
            continue;
        }
        if(auto d = set->getFrame(OB_FRAME_DEPTH)) {
            depth = d;
            depthCount++;
        }
        if(auto i = set->getFrame(OB_FRAME_IR)) {
            ir = i;
            irCount++;
        }
    }
    pipe.stop();

    std::cout << "in " << seconds << " s: " << depthCount << " depth, " << irCount << " infrared frames (asked for " << fps << " a second)\n";
    if(depth) {
        savePgm(dir + "/depth.pgm", depth);
    }
    if(ir) {
        savePgm(dir + "/infrared.pgm", ir);
    }
    return depthCount || irCount ? 0 : 3;
}
catch(ob::Error &e) {
    std::cerr << "FAILED in " << e.getFunction() << "(" << e.getArgs() << "): " << e.what() << std::endl;
    return 1;
}
