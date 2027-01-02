import assert from "node:assert/strict";
import { test } from "node:test";
import { formatRelativeTime } from "../src/utils/format-time";
import { watchRelativeTimeClock } from "../src/utils/relative-time-clock";

test("clock advances unchanged labels, pauses when hidden, and catches up on foreground", (t) => {
  const timestamp = 1_800_000_000_000;
  t.mock.timers.enable({ apis: ["Date", "setInterval"], now: timestamp });
  let onChange: ((state: string) => void) | undefined;
  let removed = false;
  const appState = {
    currentState: "active",
    addEventListener(kind: "change", listener: (state: string) => void) {
      assert.equal(kind, "change");
      onChange = listener;
      return {
        remove: () => {
          removed = true;
        },
      };
    },
  };
  const labels: string[] = [];
  const update = (now: number) =>
    labels.push(formatRelativeTime(timestamp, now));
  const stop = watchRelativeTimeClock(appState, update);
  assert.deepEqual(labels, ["just now"]);

  t.mock.timers.tick(59_999);
  assert.deepEqual(labels, ["just now"]);
  t.mock.timers.tick(1);
  assert.equal(labels.at(-1), "1m ago");
  assert.equal(labels.length, 2);

  // The tab can stay mounted while the app is backgrounded for hours.
  onChange!("background");
  t.mock.timers.tick(3 * 60 * 60_000);
  assert.equal(labels.length, 2);
  onChange!("active");
  assert.equal(labels.at(-1), "3h ago");

  stop();
  const count = labels.length;
  t.mock.timers.tick(60_000);
  assert.equal(labels.length, count);
  assert.equal(removed, true);
});

test("a newly focused list immediately gets the current time with no new notifications", (t) => {
  const timestamp = 1_800_000_000_000;
  t.mock.timers.enable({ apis: ["Date", "setInterval"], now: timestamp });
  const appState = {
    currentState: "active",
    addEventListener() {
      return { remove() {} };
    },
  };
  const labels: string[] = [];
  const update = (now: number) =>
    labels.push(formatRelativeTime(timestamp, now));
  watchRelativeTimeClock(appState, update)(); // Navigate away/blur.
  t.mock.timers.tick(2 * 60 * 60_000);
  assert.deepEqual(labels, ["just now"]);
  const stop = watchRelativeTimeClock(appState, update); // Focus again.
  assert.deepEqual(labels, ["just now", "2h ago"]);
  stop();
});
