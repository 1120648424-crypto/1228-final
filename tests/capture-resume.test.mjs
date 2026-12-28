import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { monitorCapture } from '../dist/stream-state.mjs';

function makeVideo() {
  const v = new EventTarget();
  v.paused = false;
  v.readyState = 0;
  v.videoWidth = 0;
  v.currentTime = 0;
  return v;
}

describe('monitorCapture timer regression', () => {

  it('pause before first frame clears timeout; resume still stalls then recovers on frame', async () => {
    const video = makeVideo();
    const ac = new AbortController();
    const reports = [];

    monitorCapture(video, ac.signal, (s) => reports.push(s), 10);

    // Initial report is 'waiting'
    assert.equal(reports[0], 'waiting');

    // Pause before any frame arrives — clears the timeout
    video.paused = true;
    video.dispatchEvent(new Event('pause'));

    // Wait past the 10 ms timeout; no 'stalled' should fire
    await new Promise((r) => setTimeout(r, 25));
    assert.ok(
      !reports.includes('stalled'),
      'should not report stalled while paused'
    );

    // Resume playing — restarts the timer
    video.paused = false;
    video.dispatchEvent(new Event('playing'));

    // Wait past timeout again; now 'stalled' should fire
    await new Promise((r) => setTimeout(r, 25));
    assert.ok(
      reports.includes('stalled'),
      'should report stalled after resume timeout'
    );

    // A real frame arrives — transitions to live
    video.readyState = 2;
    video.videoWidth = 640;
    video.currentTime = 1;
    video.dispatchEvent(new Event('timeupdate'));

    assert.equal(reports[reports.length - 1], 'live');

    ac.abort();
  });

  it('already-aborted signal registers no frame callback and reports nothing', () => {
    const video = makeVideo();
    let cbCalled = false;
    video.requestVideoFrameCallback = () => { cbCalled = true; return 1; };

    const ac = new AbortController();
    ac.abort();

    const reports = [];
    monitorCapture(video, ac.signal, (s) => reports.push(s), 10);

    assert.equal(cbCalled, false, 'should not register frame callback');
    assert.equal(reports.length, 0, 'should not report anything');
  });

});
