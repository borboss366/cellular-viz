# Work stretches and the decision page

The user, 27 Dec: "everything runs through me and I need to have
decisions when the agents ask me. Ideally would be that I leave brief
for them. They do a lot of stuff - then generate me a page with all
questions, feedbacks and stuff. I fill it and they continue. Also
track all of the leftover issues, so nothing is half baked."

**Status: for all the head's work.** Tried on 27 Dec on the open work
on 47 and 52 (the first page is #662). Work that runs beside the stretch
follows it too: its questions go on the same page.

## The cycle

1. **A brief.** The user gives one brief for the stretch (below).
2. **The work.** The head and its workers work through it and do not
   stop for a question they can park.
3. **One decision page.** Everything they need from the user is on it.
4. **He fills it in** and says "the page is filled". The head reads the
   answers and goes on. That starts the next stretch.

A stretch ends when every line of the brief is done or waits for the
user, or at the brief's time limit, whichever comes first.

**What is always the user's:** the look, what goes in a set, anything
the room sees, and money.

## The brief of a stretch

```
Goal: <one sentence>
Work, in order: <the items, each with its issue or its page>
Done means: <one line per item that can be checked: merged or up on
  hold, box passed, in a set or not, leftovers filed>
Not in this stretch: <what stays closed>
Time limit: <when the page is written, whatever the state>
```

"Done means" is the line the report is held against. If an item has
none, the head writes one and shows it before the work starts.

## A question during the stretch

Sort it into one of three:

| Kind | What the head does |
|---|---|
| **Can be assumed.** Another answer would redo one piece only | Take your own pick, go on, and mark it: "Assumed: ..." in the pull request's first lines. Put the question on the page |
| **Cannot go on.** Another answer would throw away most of what follows, or the step cannot be undone | Park that item, take the next one, and put the question at the top of the page |
| **Cannot wait.** The show or his work is at risk, or a worker is `blocked` on a permission question | Ask him now. Only these interrupt him |

- **Before you ask:** look for the answer in the rules, the brief and
  the scene's page. If he answered it once, it is not a question.
- **If he could not see, hear or feel the difference, it is not a
  question either** (two ways to write the same function, say). Take
  your pick and name it in the report.
- **"Not in this stretch" is a stop.** When the listed work is done
  early, write the page. Go on past the list only on his word, and
  quote that word in the pull request.
- **Never assumed, whatever the pick:** a merge, a change to a set or
  the show, a purchase, an install outside the repo folder, deleting
  something that is not in git. These wait for his word.
- **A look may be assumed to go on working, never to merge.** The pull
  request keeps `hold` until he has seen it. No answer is not a yes.
- Work built on an assumption goes in its own commits or its own
  branch, so that another answer redoes that piece only.
- The stops in `docs/AGENT_MAC_BUILDERS.md` still hold: a second fix
  that patches the first, three failures with the same cause, a review
  finding that would change a look or goes against a ruling. Stopping means that item stops. Its question goes
  on the page and the head takes the next item.

## The decision page

One GitHub issue per stretch, label `decisions`, titled
"Decisions: <what>, <date>". It opens on the phone, shows pictures, and
its boxes can be ticked there.

- **At most ten questions**, the one that blocks the most work first.
  More than ten means the brief was too thin: say so.
- Each question can be answered from the page alone, without opening
  a pull request. Plain words, no commit hashes in the question.
- A question about the look has its picture in the page: today's above,
  the new one below. For movement, a link to a clip or a live page,
  and the clip's GIF in the page so that it plays there
  (`docs/AGENT_MAC_BUILDERS.md`, "Clips in a pull request").
- The repo is public: no track, artist or people's names, as everywhere.
- **The head writes the page once.** After that only the user edits it,
  so that no tick is lost. A correction goes in a comment.
- An answer he gives somewhere else (in the terminal, in a chat) goes
  on the page the same hour, as a comment with his words, so that the
  page always shows what is still open.
- **No session ever ticks a box.** Sessions post under the user's
  account, so a session's comment carries its signature line, and an
  answer is a tick or an unsigned comment from the user's account.
  A stranger's comment is not an answer.

Copy this:

```markdown
**Filled in by you, then tell the head "the page is filled".**
Tick a box, or write in a comment ("3: smaller"). Words win over ticks.

## Done or not
| Item | Done means | Finished? |
|---|---|---|
| <item> | <the brief's line> | yes, or: no, <what is missing> |

## 1. Waits for you: nothing goes on without these
### 1. <the question>?
<one or two sentences: what it changes>
<picture, if it is about the look>
- [ ] <option A> (my pick: <why, in a few words>)
- [ ] <option B>
No answer: this stays parked.

## 2. Already going on with my pick
### 2. <the question>?
<one or two sentences> <picture>
- [ ] <option A> (what I took: <why>)
- [ ] <option B> (redoes: <what, how long>)
No answer: my pick stays. <For a look: it stays on hold, not merged.>

## 3. Decide once
Questions of a kind that came up more than once. Your answer becomes a rule.
### 3. <the question>, from now on?
- [ ] <the rule, as it would be written>
- [ ] Keep asking me

## 4. Ready for you to merge
- <pull request>: <what it changes, in one line>

## 5. Leftovers (<N> open), oldest first
No tick: it stays parked.
- <issue>: <what is unfinished, and what it costs to leave it>. My pick: <do, drop or keep, and why>
  - [ ] do it next
  - [ ] drop it
```

A part with nothing in it says "nothing".

**After he has filled it in**, the head:

1. answers on the page with one comment: each number, what it understood,
   and what it does next. An unclear answer or two ticks: ask about that
   one only;
2. redoes what an answer changed, and takes `hold` off what he approved;
3. writes each "decide once" answer into the rules, on the page it
   belongs to, with the date and his words, in a small docs pull request;
4. closes the leftovers he dropped, saying "dropped by the user, <date>";
5. closes the decision page when every answer is carried out.

## Leftovers

A leftover is something started and not finished: a finding not fixed, a
check skipped or not possible here, a part left out, a "later" in a
report. An idea for something new is not one: that is `later`, as today.

- **It becomes an issue with the label `leftover` the moment it is
  parked**, by whoever parks it. The issue says what is unfinished,
  where, what it costs to leave it, and what finished means.
- A report, a pull request or a session's memory may name a leftover
  only with its issue number.
- Look for an open issue on it first. Small ones on the same file or
  scene share one issue.
- **The cap: no new scene starts while more than ten are open.** The
  head says so and proposes which to do or drop.
- **A small one that changes nothing he can see** (a check, a tool, a
  test that failed once) needs no verdict: the head does it at the
  start of the next stretch.
- The user gives the verdict on the rest, on the page: do, drop or keep
  parked.
