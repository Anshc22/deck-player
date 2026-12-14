(function(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.DeckLiveSpeed = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function() {
  // Self-contained so the same measurement runs in cross-origin player frames.
  function inspect(video, live, target) {
    if (!live || !video || video.paused || video.ended || video.seeking || !Number.isFinite(video.currentTime) || !(video.playbackRate > 1.01)) return null;
    try {
      const ranges = video.seekable;
      if (!ranges || !ranges.length) return null;
      const end = ranges.end(ranges.length - 1), start = ranges.start(ranges.length - 1), t = video.currentTime;
      if (!Number.isFinite(end) || !Number.isFinite(start) || end <= start || t < start - .25 || t > end + 1) return null;
      const gap = Math.max(0, end - t);
      // Leave room for the next live segment and a delayed telemetry response.
      const margin = Math.min(8, Math.max(4, 2 + (video.playbackRate - 1) * 2));
      const atTarget = Number.isFinite(target) && target >= start && target <= end && end - target <= 30 && target - t <= 1.5;
      return gap <= margin || atTarget ? { gap, margin } : null;
    } catch (_) { return null; }
  }
  return { inspect };
});
