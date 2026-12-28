/**
 * The public /demo shortlist. Everything here is fictional: people, company, code and interviews.
 * Static data, no database. shortlist.test.ts checks that every quote really is in the transcript.
 */
import { overallScore, type ScoreParts } from '../scoring';
import type { RankingEntry } from '../report';

export type CodeProof = { file: string; start: number; lines: { text: string; hot: boolean }[]; note: string };
export type Proof = { quote: string; why: string; code: CodeProof };
export type Proofs = Record<keyof ScoreParts, Proof>;
type Turn = { seq: number; role: 'interviewer' | 'candidate'; text: string; q: number | null };

export type DemoCandidate = {
  entry: RankingEntry;
  email: string;
  codeSummary: string;
  summary: string;
  sub: { understanding_of_own_code: number; communication: number; depth: number };
  transcript: Turn[];
  proofs: Proofs;
};

/** Lines starting with "»" are the ones the score is based on. */
function code(file: string, start: number, src: string, note: string): CodeProof {
  const lines = src.replace(/^\n|\n$/g, '').split('\n').map((l) => ({ hot: l.startsWith('»'), text: l.replace(/^»/, '') }));
  return { file, start, lines, note };
}

type Raw = {
  name: string;
  scores: ScoreParts;
  sub: [own: number, communication: number, depth: number];
  strengths: string;
  watch_out: string;
  ask: string;
  note: string;
  codeSummary: string;
  summary: string;
  /** answers to: the allocation walk-through, the race, then two questions about this repo */
  a: [string, string, string, string];
  q3: string;
  q4: string;
  proofs: Proofs;
};

const Q1 = 'Walk me through how your code decides between accepting a booking, partly accepting it, or suggesting another slot.';
const Q2 = 'What happens if two offices book the last meals in a slot at the same moment?';

const RAW: Raw[] = [
  {
    name: 'Ananya R.',
    scores: { code_quality: 93, problem_solving: 90, interview: 92, tests_docs: 85 },
    sub: [94, 90, 88],
    strengths: 'Allocation is one pure function, and the database write is a single transaction with a row lock.',
    watch_out: 'A failed booking leaves no log line, so support would be guessing.',
    ask: 'How would this behave with a million bookings a day, and what would you log?',
    note: 'Cleanest code, clearest explanation',
    codeSummary: 'A layered booking API. The rules live in a pure function, the write is one locked transaction, and a repeated request is recognised by its idempotency key.',
    summary: 'Explained the allocation rules and the locking precisely, including why the lock is on the slot row and not the table. Raised retries before being asked. Did not bring up monitoring.',
    a: [
      "allocate() reads the kitchen's remaining meals and the riders left for that slot and takes the smaller of the two. If the request fits, it accepts. If only part fits, it accepts that part. Otherwise it looks at the next two slots and suggests the nearest one with room.",
      'Both requests go through one transaction that locks the slot row with select for update, so the second one waits and then sees the updated count. I also send an idempotency key from the client, so if the network retries the same request it is not booked twice.',
      'I wanted to test the rules without a database. So allocate() takes plain numbers and returns a decision, and only the booking service knows about Postgres.',
      'I wrote the tests from the challenge brief, one per rule: full, partial, overflow, and no riders. The README lists what I skipped, like cancellations.',
    ],
    q3: 'Why is allocate() in its own file, away from the database code?',
    q4: 'How did you decide what to test?',
    proofs: {
      code_quality: {
        quote: 'allocate() takes plain numbers and returns a decision, and only the booking service knows about Postgres',
        why: 'Separated the rules from the storage on purpose, and could say what that bought.',
        code: code('src/allocate.ts', 12, `
export function allocate(req: Request, slot: Slot, next: Slot[]): Decision {
»  const room = Math.min(slot.mealsLeft, slot.ridersLeft * MEALS_PER_RIDER);
»  if (req.meals <= room) return { kind: 'accepted', meals: req.meals };
»  if (room > 0) return { kind: 'partial', meals: room, rest: req.meals - room };

  const other = next.slice(0, 2).find((s) => fits(req, s));
  return { kind: 'suggest', slot: other?.id ?? null };
}`, 'A pure function: no database, no clock, every outcome is a named type.'),
      },
      problem_solving: {
        quote: 'if the network retries the same request it is not booked twice',
        why: 'Handled a failure the brief never mentioned: a retry that would double-book.',
        code: code('src/booking.ts', 31, `
return db.transaction(async (tx) => {
»  const seen = await tx.bookings.findByKey(req.idempotencyKey);
»  if (seen) return seen;

»  const slot = await tx.slots.lockForUpdate(req.slotId);
  const decision = allocate(req, slot, await tx.slots.after(slot));
  return tx.bookings.save(req, decision);
});`, 'Repeat requests return the first result; the row lock makes the second office wait.'),
      },
      interview: {
        quote: 'locks the slot row with select for update, so the second one waits and then sees the updated count',
        why: 'An exact account of the race and of why this lock is enough.',
        code: code('src/repo/slots.ts', 18, `
async lockForUpdate(id: string): Promise<Slot> {
»  const { rows } = await this.tx.query(
»    'select * from slots where id = $1 for update', [id],
»  );
  if (!rows[0]) throw new SlotNotFound(id);
  return toSlot(rows[0]);
}`, 'The lock from the interview, exactly where it was said to be.'),
      },
      tests_docs: {
        quote: 'I wrote the tests from the challenge brief, one per rule',
        why: 'Tests map to the rules one to one. Marks lost: nothing covers two bookings at once.',
        code: code('tests/allocate.test.ts', 9, `
describe('allocate', () => {
»  it('accepts when meals and riders both have room', …);
»  it('accepts part of the order when the kitchen runs short', …);
»  it('suggests the nearest later slot when nothing fits', …);
»  it('treats zero riders as a full slot', …);
});`, 'Each test name is a sentence from the brief.'),
      },
    },
  },
  {
    name: 'Mohit K.',
    scores: { code_quality: 88, problem_solving: 92, interview: 80, tests_docs: 88 },
    sub: [82, 70, 78],
    strengths: 'Fewest moving parts: the capacity rule is one conditional SQL update plus a check constraint.',
    watch_out: 'Answers were rushed, and thinking about scale was thin.',
    ask: 'Which design choice would you change now, and why?',
    note: 'Smartest solution, rushed interview',
    codeSummary: 'A compact service that lets Postgres enforce capacity. Little code, strong edge-case tests, short README.',
    summary: 'Knows exactly why the SQL approach is safe. Answers were quick and sometimes too short. Openly unsure about scaling beyond one database.',
    a: [
      "It's basically one SQL query. It updates the slot only where booked plus requested is under capacity, and if no row comes back we try the partial amount, then we suggest the next slot.",
      "The database handles it, because the update is atomic, and the check constraint also stops it going over. At bigger scale I'm not fully sure, maybe we'd need a queue or something.",
      'Less code, less to go wrong. If the rule sits in the update itself, nobody can forget to call it.',
      'I tried to break it. Zero riders, a booking exactly at the cut-off, a request for more than the whole kitchen can cook.',
    ],
    q3: 'Why put the capacity rule in SQL and not in TypeScript?',
    q4: 'How did you pick your test cases?',
    proofs: {
      code_quality: {
        quote: 'If the rule sits in the update itself, nobody can forget to call it',
        why: 'A deliberate choice with a real benefit, explained in one sentence.',
        code: code('src/book.ts', 14, `
export async function book(db: Db, r: BookingRequest) {
»  const full = await db.one(TAKE_MEALS, [r.meals, r.slotId]);
»  if (full) return accepted(r.meals);

  const part = await db.one(TAKE_WHAT_IS_LEFT, [r.meals, r.slotId]);
  return part ? partial(part.taken) : suggestNext(db, r);
}`, 'Three outcomes, read top to bottom. Two of the SQL names could be clearer.'),
      },
      problem_solving: {
        quote: 'It updates the slot only where booked plus requested is under capacity',
        why: 'The check and the write are one step, so the race cannot happen.',
        code: code('src/sql/take_meals.sql', 1, `
update slots
»   set booked = booked + $1
» where id = $2
»   and booked + $1 <= least(capacity, riders * 12)
returning id, booked;`, 'One statement replaces a lock, a read and a write.'),
      },
      interview: {
        quote: "At bigger scale I'm not fully sure, maybe we'd need a queue or something",
        why: 'Right on correctness, thin on scale. This is what held the interview score at 80.',
        code: code('migrations/002_slots.sql', 6, `
create table slots (
  id        uuid primary key,
  capacity  int not null,
  riders    int not null,
  booked    int not null default 0,
»  constraint never_overbook check (booked <= capacity)
);`, 'The safety net from the interview: even a buggy query cannot overbook.'),
      },
      tests_docs: {
        quote: 'I tried to break it. Zero riders, a booking exactly at the cut-off',
        why: 'Tests go for the edges, not the happy path.',
        code: code('tests/book.test.ts', 40, `
»it('rejects a booking one second after the cut-off', async () => {
»  const r = await book(db, at('10:00:01', { meals: 5 }));
»  expect(r).toEqual({ kind: 'closed', cutOff: '10:00' });
});

»it('never overbooks with 50 parallel requests', async () => {
»  await Promise.all(times(50, () => book(db, one)));
  expect(await booked(db)).toBe(40);
});`, 'One of only two candidates to test parallel bookings.'),
      },
    },
  },
  {
    name: 'Sana F.',
    scores: { code_quality: 85, problem_solving: 84, interview: 88, tests_docs: 80 },
    sub: [88, 90, 84],
    strengths: 'Best-documented decisions: a short log of what was chosen, what was rejected, and why.',
    watch_out: 'Most of the logic sits in one 340-line file.',
    ask: 'How would you split this into modules?',
    note: 'Thinks in trade-offs; needs structure',
    codeSummary: 'Careful rules for mismatched kitchen and rider limits, with serializable transactions. The structure needs work: one large file does most of it.',
    summary: 'Clear, structured explanations that always came with the trade-off. Good grasp of isolation levels. Agreed at once that the code needs splitting up.',
    a: [
      'I check two limits, meals for the kitchen and riders for the slot, and the booking only goes through if both have room. If one of them is short I offer the part that fits and show the next slot where both limits are free.',
      'I wrapped the booking in a transaction with serializable isolation, so if two land together one of them fails and I retry it once. I wrote about this trade-off in the README, because retries can make the user wait.',
      'Honestly it grew. The limits are nicely separated as functions, but they should not live next to the HTTP handlers. I would move the rules out first.',
      'I kept a decision log while building. Every time I changed my mind I wrote one line about why, so the README is mostly that.',
    ],
    q3: 'server.ts is 340 lines long. How did that happen?',
    q4: 'Your README has a decision log. What is it for?',
    proofs: {
      code_quality: {
        quote: 'they should not live next to the HTTP handlers',
        why: 'Good small functions in the wrong place, and the fix was named unprompted.',
        code: code('src/server.ts', 118, `
»const kitchenRoom = (s: Slot) => s.capacity - s.cooked;
»const riderRoom = (s: Slot) => s.riders * PER_RIDER - s.assigned;
»const hasRoom = (s: Slot, n: number) =>
»  kitchenRoom(s) >= n && riderRoom(s) >= n;

app.post('/bookings', async (req, res) => {
  const body = Booking.parse(req.body);`, 'Clear rules, but in the same file as the routes.'),
      },
      problem_solving: {
        quote: 'the booking only goes through if both have room',
        why: 'Treats kitchen and rider limits as separate facts, which most submissions merged into one.',
        code: code('src/server.ts', 171, `
»const later = slots
»  .filter((s) => s.start > slot.start)
»  .find((s) => hasRoom(s, body.meals));

return res.json({
  status: 'partial',
  booked: room,
»  next: later ? { slot: later.id, at: later.start } : null,
});`, 'Only suggests a slot where the whole order fits.'),
      },
      interview: {
        quote: 'if two land together one of them fails and I retry it once',
        why: 'Picked serializable isolation knowing its cost, and said what the user would notice.',
        code: code('src/server.ts', 142, `
»for (let attempt = 0; attempt < 2; attempt++) {
  try {
»    return await db.tx({ isolation: 'serializable' }, run);
  } catch (e) {
»    if (!isSerializationFailure(e) || attempt === 1) throw e;
  }
}`, 'Exactly the single retry described in the interview.'),
      },
      tests_docs: {
        quote: 'Every time I changed my mind I wrote one line about why',
        why: 'The README answers a reviewer’s next question. Marks lost: partial bookings have one test.',
        code: code('README.md', 44, `
## Decisions
»- Serializable, not row locks: two limits live in two tables.
»- One retry, not three: a slow answer is worse than "try 12:30".
»- No waitlist: the brief says suggest, not queue.

## With one more day
- Split server.ts into rules / routes / storage`, 'What was chosen, what was rejected, what is next.'),
      },
    },
  },
  {
    name: 'Rohit P.',
    scores: { code_quality: 82, problem_solving: 86, interview: 78, tests_docs: 75 },
    sub: [80, 62, 70],
    strengths: 'A simple, readable data model that stays correct under parallel bookings.',
    watch_out: 'Quiet: needed prompting to go past the first sentence.',
    ask: 'If rider numbers change mid-day, what in your design has to change?',
    note: 'Solid and correct, says little',
    codeSummary: 'One counter row per slot, updated in a transaction. Small, correct, easy to follow. Docs cover setup only.',
    summary: 'Every answer was correct, and most were brief. Understands the locking. Rarely went beyond the question without a follow-up.',
    a: [
      'It checks the kitchen capacity and the riders for that slot and books what fits. If nothing fits it returns the next slot.',
      'I used a unique counter row per slot and update it inside a transaction, so two bookings cannot both take the last meals.',
      'I drew the tables first. One row per slot felt easiest to reason about, so everything reads and writes that one row.',
      'Mostly the allocation. I did not document much beyond how to run it.',
    ],
    q3: 'How did you arrive at one counter row per slot?',
    q4: 'What do your tests and README cover?',
    proofs: {
      code_quality: {
        quote: 'everything reads and writes that one row',
        why: 'One source of truth, chosen before writing code.',
        code: code('src/schema.ts', 8, `
»export const slotCounters = pgTable('slot_counters', {
»  slotId: uuid('slot_id').primaryKey(),
»  mealsLeft: integer('meals_left').notNull(),
»  ridersLeft: integer('riders_left').notNull(),
});`, 'A four-line model the rest of the code leans on.'),
      },
      problem_solving: {
        quote: 'books what fits. If nothing fits it returns the next slot',
        why: 'Covers all three outcomes without special cases.',
        code: code('src/allocate.ts', 5, `
»const take = Math.min(want, counter.mealsLeft, counter.ridersLeft * 10);
»if (take === 0) return { booked: 0, next: await nextOpen(tx, slotId) };

await tx.update(slotCounters)
  .set({ mealsLeft: counter.mealsLeft - take })
  .where(eq(slotCounters.slotId, slotId));
»return { booked: take, left: want - take };`, 'Full and partial bookings are the same line of maths.'),
      },
      interview: {
        quote: 'two bookings cannot both take the last meals',
        why: 'The right conclusion, given in one sentence. Depth only came with follow-ups.',
        code: code('src/book.ts', 11, `
»await db.transaction(async (tx) => {
»  const [counter] = await tx.select().from(slotCounters)
»    .where(eq(slotCounters.slotId, slotId)).for('update');
  return allocate(tx, counter, want, slotId);
});`, 'The transaction from the interview.'),
      },
      tests_docs: {
        quote: 'I did not document much beyond how to run it',
        why: 'Good rule tests, but a reader has to work out the decisions alone.',
        code: code('README.md', 1, `
# slot-booker
»npm install
»npm run db:push
»npm run dev

Run the tests with \`npm test\`.`, 'This is the whole README.'),
      },
    },
  },
  {
    name: 'Priya S.',
    scores: { code_quality: 79, problem_solving: 78, interview: 84, tests_docs: 82 },
    sub: [84, 88, 78],
    strengths: 'Explains every rule with a worked example, in the README and out loud.',
    watch_out: 'Missed the duplicate booking when a request is retried.',
    ask: 'How would you stop the same booking being saved twice after a network retry?',
    note: 'Great communicator, one real gap',
    codeSummary: 'Clear rules and good partial-booking tests. Nothing protects against the same request arriving twice.',
    summary: 'Clear thinker and communicator. Had not considered retries, then reasoned through to a working fix during the interview.',
    a: [
      'I split the request into what the kitchen can cook and what the riders can carry, and book the minimum. Then the UI shows the rest as a suggestion for the next slot.',
      "I hadn't thought about the same request coming twice. I think I'd add a request id and ignore repeats, and for two different offices the transaction keeps the count right.",
      'I named things the way the kitchen would say them. Can cook, can carry, book the smaller one.',
      'For each rule I wrote a small example with real numbers, forty meals and three riders, and then turned that same example into a test.',
    ],
    q3: 'Your function names read almost like sentences. Was that on purpose?',
    q4: 'How do your README examples and your tests relate?',
    proofs: {
      code_quality: {
        quote: 'I named things the way the kitchen would say them',
        why: 'The code can be read aloud to someone who runs the kitchen.',
        code: code('src/rules.ts', 7, `
»const canCook = kitchen.capacity - kitchen.booked;
»const canCarry = riders.free * riders.boxSize;
»const canBook = Math.min(canCook, canCarry);

if (canBook >= order.meals) return confirm(order);
return split(order, canBook);`, 'Names carry the rule, so no comment is needed.'),
      },
      problem_solving: {
        quote: "I hadn't thought about the same request coming twice",
        why: 'The main gap: a retry books twice. Open about it, and the proposed fix is the right one.',
        code: code('src/bookings.ts', 22, `
router.post('/', async (req, res) => {
»  const order = Order.parse(req.body);
»  const result = await bookInTransaction(order);
  res.status(201).json(result);
});`, 'No request id is read or stored, so a repeat is a new booking.'),
      },
      interview: {
        quote: "I think I'd add a request id and ignore repeats",
        why: 'Found the fix live, under an unprepared question.',
        code: code('src/bookings.ts', 41, `
async function bookInTransaction(order: Order) {
»  return db.transaction(async (tx) => {
»    const kitchen = await tx.kitchens.lock(order.kitchenId);
    const riders = await tx.riders.freeAt(order.slot);
    return tx.bookings.insert(decide(order, kitchen, riders));
  });
}`, 'Two different offices are handled; the same request twice is not.'),
      },
      tests_docs: {
        quote: 'turned that same example into a test',
        why: 'Docs and tests use the same numbers, so they cannot drift apart quietly.',
        code: code('tests/rules.test.ts', 15, `
»// README example 2: 40 meals wanted, 3 riders x 12 boxes
»it('books 36 now and suggests a slot for the other 4', () => {
»  const r = decide(order(40), kitchen(80), riders(3, 12));
»  expect(r).toEqual({ booked: 36, rest: 4 });
});`, 'The README example, running as a test.'),
      },
    },
  },
  {
    name: 'Arjun M.',
    scores: { code_quality: 78, problem_solving: 80, interview: 74, tests_docs: 70 },
    sub: [76, 70, 72],
    strengths: 'Handles the slot-boundary cases, and ships a small UI that works end to end.',
    watch_out: 'Unclear names, and a lock that only works on one server.',
    ask: 'Rename your three most confusing functions and explain the new names.',
    note: 'Good logic, hard to read',
    codeSummary: 'Correct allocation with an in-memory lock per kitchen. Works on a single server. Names make it slower to review than it should be.',
    summary: 'Walked through the logic in order. Knows the in-memory lock is a single-server fix. Naming slowed the walkthrough down.',
    a: [
      'The function loops over the slots from the requested one, and the first slot with enough meals and riders gets the booking, otherwise it books what it can in the requested one.',
      'I use a lock in Node with a map of promises per kitchen, so requests for one kitchen run one after the other. It would not work with two servers, I know that.',
      'Yes, proc2 is the partial version. I meant to rename it and ran out of time.',
      'I tested the slot boundaries, because 12:30 can belong to two slots if you get it wrong. I did not test the lock.',
    ],
    q3: 'What does proc2 do, and why is it called that?',
    q4: 'What did you test, and what did you leave out?',
    proofs: {
      code_quality: {
        quote: 'I meant to rename it and ran out of time',
        why: 'The structure is fine. The names make every reader stop.',
        code: code('src/alloc.ts', 20, `
»const r = proc(q, s0, arr);
»if (r.f) return r;
»return proc2(q, s0);  // partial

function proc(q: Q, s0: S, arr: S[]) {`, 'q, s0, r.f, proc2: each one has to be looked up.'),
      },
      problem_solving: {
        quote: 'the first slot with enough meals and riders gets the booking',
        why: 'Correct search order, including the case where a time sits on a boundary.',
        code: code('src/alloc.ts', 26, `
»for (const s of arr) {
»  if (s.from < s0.from) continue;
»  if (t >= s.from && t < s.to && ok(q, s)) return hit(s);
}`, 'Half-open ranges: 12:30 belongs to one slot only.'),
      },
      interview: {
        quote: 'It would not work with two servers, I know that',
        why: 'Knows the limit of this design, though not what would replace it.',
        code: code('src/lock.ts', 3, `
»const chain = new Map<string, Promise<unknown>>();

export function withLock<T>(id: string, fn: () => Promise<T>) {
»  const next = (chain.get(id) ?? Promise.resolve()).then(fn);
»  chain.set(id, next.catch(() => {}));
  return next;
}`, 'A neat queue per kitchen, in one process’s memory.'),
      },
      tests_docs: {
        quote: 'I did not test the lock',
        why: 'Boundary tests are good. The riskiest part of the code has none.',
        code: code('tests/alloc.test.ts', 11, `
»it('12:30 belongs to the 12:30 slot, not the 12:00 one', () => {
»  expect(slotFor('12:30').from).toBe('12:30');
});

it('14:29 is the last bookable minute', …);`, 'Covers the boundaries. lock.ts has no test file.'),
      },
    },
  },
  {
    name: 'Kavya N.',
    scores: { code_quality: 74, problem_solving: 72, interview: 78, tests_docs: 76 },
    sub: [74, 90, 70],
    strengths: 'Readable code, and the clearest plain-language explanations in the group.',
    watch_out: 'Knew about the race condition and shipped without the fix.',
    ask: 'Which three tests would you add first, and why those?',
    note: 'Explains beautifully, race not fixed',
    codeSummary: 'One readable function with useful comments. The capacity check and the write are separate steps, so parallel bookings can overbook.',
    summary: 'Strong communicator. Spotted the race and the fix without a hint. The fix is not in the code.',
    a: [
      'So the idea is simple: we check how many meals are left and how many riders are left, and we accept up to whichever is smaller. I kept it in one function so the rule is easy to read.',
      'Right now two bookings could both read the same number, I realised that late. The fix would be to lock the row or do the check and update in one SQL statement.',
      'I comment the why, not the what. If a line looks odd, like the minus one for the driver, I say where it comes from.',
      'The README explains the rule with a drawing. For tests I only covered the full booking, partial is missing.',
    ],
    q3: 'How do you decide when to write a comment?',
    q4: 'What would I learn from your README and tests?',
    proofs: {
      code_quality: {
        quote: 'I comment the why, not the what',
        why: 'Comments explain the odd line and leave the obvious ones alone.',
        code: code('src/book.js', 9, `
»// One rider always stays back for walk-in orders (see brief, para 2)
»const ridersFree = slot.riders - 1;
const mealsLeft = slot.capacity - slot.booked;

return Math.min(wanted, mealsLeft, ridersFree * 10);`, 'The comment points to the reason, not the maths.'),
      },
      problem_solving: {
        quote: 'two bookings could both read the same number, I realised that late',
        why: 'Found the bug without help. It is still in the submission.',
        code: code('src/book.js', 24, `
»const slot = await db.get('select * from slots where id = ?', id);
»const n = howMany(slot, wanted);
// ... another request can land here
»await db.run('update slots set booked = ? where id = ?',
»  slot.booked + n, id);`, 'Read, think, write: two requests can both pass the check.'),
      },
      interview: {
        quote: 'lock the row or do the check and update in one SQL statement',
        why: 'Named both standard fixes, in plain words.',
        code: code('src/book.js', 16, `
»export async function book(id, wanted) {
»  // TODO: lock this, two offices can overlap
  const slot = await db.get('select * from slots where id = ?', id);`, 'The TODO shows this was known before the interview.'),
      },
      tests_docs: {
        quote: 'I only covered the full booking, partial is missing',
        why: 'A helpful README, with tests for half the behaviour.',
        code: code('tests/book.test.js', 5, `
»test('books everything when there is room', async () => {
»  expect(await book('s1', 10)).toBe(10);
});

»test.todo('books part of the order when the kitchen is short');`, 'The gap is marked, not hidden.'),
      },
    },
  },
  {
    name: 'Imran H.',
    scores: { code_quality: 72, problem_solving: 74, interview: 70, tests_docs: 68 },
    sub: [62, 72, 60],
    strengths: 'Tidy, consistent code, and a graceful "nothing left today" message.',
    watch_out: 'Not sure how the submitted code handles two bookings at once.',
    ask: 'Show us where two simultaneous bookings are handled in your code.',
    note: 'Neat code, shaky on follow-ups',
    codeSummary: 'Consistent style and sensible types. Concurrency is left to the ORM, without a transaction.',
    summary: 'Describes what each function returns well. Unsure about concurrency in the submitted code. Slower on trade-off questions.',
    a: [
      'allocate takes the office, slot and count, checks the remaining meals, and returns accepted, partial or a suggested slot object.',
      "I think the database would handle it. I'm not sure if I used a transaction there, I would need to check.",
      'I set up the linter on day one and kept every handler in the same shape, parse, call, respond.',
      'There are tests for the messages the user sees. The README has the setup and a screenshot.',
    ],
    q3: 'Your handlers all look alike. Tell me about that.',
    q4: 'What do your tests check?',
    proofs: {
      code_quality: {
        quote: 'kept every handler in the same shape, parse, call, respond',
        why: 'Easy to find your way around. The layers under the handlers are thinner.',
        code: code('src/routes/bookings.ts', 6, `
»const body = parse(BookingBody, req);
»const result = await allocate(body);
»return respond(res, result);`, 'All six handlers follow these three lines.'),
      },
      problem_solving: {
        quote: 'returns accepted, partial or a suggested slot object',
        why: 'All outcomes are covered, including a day with nothing left.',
        code: code('src/allocate.ts', 33, `
»if (!suggestion) {
»  return {
»    status: 'sold_out',
»    message: 'Lunch is fully booked today. Try tomorrow from 9:00.',
»  };
}`, 'The only submission with a real answer for a sold-out day.'),
      },
      interview: {
        quote: "I'm not sure if I used a transaction there, I would need to check",
        why: 'There is none. An honest answer, but this is the core of the challenge.',
        code: code('src/allocate.ts', 18, `
»const slot = await prisma.slot.findUnique({ where: { id } });
const take = Math.min(count, slot.capacity - slot.booked);
»await prisma.slot.update({
»  where: { id }, data: { booked: slot.booked + take },
»});`, 'Two separate calls, no transaction.'),
      },
      tests_docs: {
        quote: 'There are tests for the messages the user sees',
        why: 'Checks the wording, not the numbers behind it.',
        code: code('tests/messages.test.ts', 4, `
»it('says how many meals were booked', () => {
»  expect(message(partial(6, 10))).toBe('6 of 10 meals booked.');
});`, 'Useful, but the allocation itself is untested.'),
      },
    },
  },
  {
    name: 'Divya T.',
    scores: { code_quality: 70, problem_solving: 68, interview: 72, tests_docs: 74 },
    sub: [72, 76, 74],
    strengths: 'An original idea: a waitlist that fills freed meals on its own.',
    watch_out: 'A booking at 14:30 falls outside the last slot.',
    ask: 'What happens to a booking at exactly 14:30 in your code?',
    note: 'Creative, with a broken edge case',
    codeSummary: 'Adds a waitlist worker on top of the basic booking flow. The worker is safe; the booking path is not locked and the last slot has an off-by-one.',
    summary: 'Original idea, explained well. Knows the booking path has a race. Did not know about the last-slot bug until asked.',
    a: [
      'Instead of only suggesting a slot, I put the extra meals on a waitlist, and when another office cancels the waitlist fills automatically in order.',
      'The waitlist job runs one at a time so it is safe, but the booking itself is not locked, so the last meals could be double booked.',
      'I spent most of the time on the waitlist because it felt more useful than a suggestion. The booking part I kept basic.',
      'The README has screenshots and every command. I have tests for the waitlist order, not for the slot times.',
    ],
    q3: 'Where did most of your 48 hours go?',
    q4: 'What is covered by your tests and README?',
    proofs: {
      code_quality: {
        quote: 'The booking part I kept basic',
        why: 'The waitlist is tidy. The core path got less care.',
        code: code('src/waitlist.ts', 12, `
»export async function fill(slotId: string, freed: number) {
»  for (const w of await waiting(slotId)) {
»    if (freed <= 0) break;
»    freed -= await give(w, Math.min(w.meals, freed));
  }
}`, 'Short and readable: first come, first served.'),
      },
      problem_solving: {
        quote: 'when another office cancels the waitlist fills automatically in order',
        why: 'Goes past the brief with something users would want, but the last slot is broken.',
        code: code('src/slots.ts', 9, `
export const slotAt = (t: Time) =>
»  SLOTS.find((s) => t > s.from && t < s.to);
»// SLOTS ends at { from: '14:00', to: '14:30' }`, 'A 14:30 booking matches no slot. So does one at exactly 12:00.'),
      },
      interview: {
        quote: 'the booking itself is not locked, so the last meals could be double booked',
        why: 'Accurate about which half is safe and which is not.',
        code: code('src/worker.ts', 5, `
»// concurrency 1: two fills can never overlap
»new Worker('waitlist', fillJob, { concurrency: 1 });`, 'The half that is safe, for the reason given.'),
      },
      tests_docs: {
        quote: 'I have tests for the waitlist order, not for the slot times',
        why: 'The README is easy to follow. The missing tests are where the bug is.',
        code: code('tests/waitlist.test.ts', 8, `
»it('fills the oldest request first', async () => {
»  await fill('s1', 5);
»  expect(await names()).toEqual(['Office A']);
});`, 'Good tests for the new feature only.'),
      },
    },
  },
  {
    name: 'Harsh V.',
    scores: { code_quality: 68, problem_solving: 70, interview: 66, tests_docs: 60 },
    sub: [66, 74, 56],
    strengths: 'The basics work, and what is unfinished was stated openly.',
    watch_out: 'No partial bookings, no locking, two tests.',
    ask: 'How would you add partial bookings to what you have now?',
    note: 'Honest start, needs mentoring',
    codeSummary: 'A small working app that accepts or rejects a booking. Partial bookings and concurrency are missing.',
    summary: 'Honest and positive. Knows what is missing and roughly how to fix it. Limited depth for now.',
    a: [
      "It checks if the slot has enough meals. If yes it books, if not it shows an error. I didn't finish the partial booking part.",
      'Both would go through I think, because there is no lock. With one more day I would add a transaction.',
      'I wanted something working first, so I built it end to end on day one and then ran out of time to go deeper.',
      'Two tests, one that books and one that fails. I know that is thin.',
    ],
    q3: 'How did you plan the 48 hours?',
    q4: 'What do your tests cover?',
    proofs: {
      code_quality: {
        quote: 'I built it end to end on day one',
        why: 'Simple code that runs. Rules, storage and responses share one handler.',
        code: code('src/index.js', 14, `
app.post('/book', async (req, res) => {
»  const slot = await Slot.findById(req.body.slotId);
»  if (slot.left < req.body.meals) {
»    return res.status(400).send('Not enough meals');
  }`, 'Works, with little room to grow.'),
      },
      problem_solving: {
        quote: "I didn't finish the partial booking part",
        why: 'One of the three required outcomes is an error message.',
        code: code('src/index.js', 20, `
»  // TODO partial booking
»  slot.left -= req.body.meals;
»  await slot.save();
  res.send({ ok: true });`, 'All or nothing: 9 meals left means an order for 10 fails.'),
      },
      interview: {
        quote: 'Both would go through I think, because there is no lock',
        why: 'Correct about the code, and knows the first step to fix it.',
        code: code('src/index.js', 21, `
»  slot.left -= req.body.meals;
»  await slot.save();`, 'Two requests can both subtract from the same number.'),
      },
      tests_docs: {
        quote: 'Two tests, one that books and one that fails',
        why: 'A start, but no edge case from the brief is covered.',
        code: code('test/book.test.js', 6, `
»it('books', async () => { … });
»it('fails when full', async () => { … });`, 'The full test suite.'),
      },
    },
  },
];

const slug = (name: string) => name.toLowerCase().replace(/[^a-z]+/g, '-').replace(/-$/, '');

export const DEMO_CANDIDATES: DemoCandidate[] = RAW.map((r) => ({ r, overall: overallScore(r.scores) }))
  .sort((a, b) => b.overall - a.overall)
  .map(({ r, overall }, i) => {
    const id = `demo-${slug(r.name)}`;
    const turns: [Turn['role'], string, number | null][] = [
      ['interviewer', 'Hi, thanks for joining. I’ll ask a few questions about your own Slot Booker code. Ready?', null],
      ['candidate', 'Yes, ready.', null],
      ...([Q1, Q2, r.q3, r.q4].flatMap((q, n) => [
        ['interviewer', q, n + 1],
        ['candidate', r.a[n], n + 1],
      ]) as [Turn['role'], string, number][]),
      ['interviewer', 'Thanks, that’s all from me. You’ll hear from Forge10 after the role closes.', null],
    ];
    return {
      entry: {
        rank: i + 1,
        submission_id: id,
        interview_id: id,
        name: r.name,
        overall,
        scores: r.scores,
        adjusted: [],
        repo_url: '',
        strengths: r.strengths,
        watch_out: r.watch_out,
        ask_in_interview: r.ask,
        note: r.note,
      },
      email: `${slug(r.name)}@example.com`,
      codeSummary: r.codeSummary,
      summary: r.summary,
      sub: { understanding_of_own_code: r.sub[0], communication: r.sub[1], depth: r.sub[2] },
      transcript: turns.map(([role, text, q], seq) => ({ seq: seq + 1, role, text, q })),
      proofs: r.proofs,
    };
  });

export const DEMO_ROLE = {
  title: 'Junior Full-stack Developer',
  company: 'TiffinRoute',
  challenge: { title: 'Slot Booker: fair lunch slots under kitchen limits', time_limit_hours: 48 },
  funnel: { registered: 64, submitted: 31, screened: 31, invited: 12, interviewed: 12, shortlisted: 10, flagged: 2 },
  generated_at: '2026-12-27T09:30:00Z',
  published_at: '2026-12-27T12:00:00Z',
};
