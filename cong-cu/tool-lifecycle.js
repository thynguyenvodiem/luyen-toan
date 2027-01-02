/**
 * tool-lifecycle.js
 * Automatic resource tracker & deterministic teardown for lazy-loaded Math Lab tools.
 * Tracks every requestAnimationFrame, timer, and EventTarget listener inside the tool
 * so returning to "< Công cụ" immediately cancels all animation loops, detaches all
 * event listeners, and releases Canvas GPU buffers.
 */
(function (global) {
  'use strict';

  if (global.__mathToolLifecycleInstalled) return;
  global.__mathToolLifecycleInstalled = true;

  let destroyed = false;

  const origRAF = global.requestAnimationFrame ? global.requestAnimationFrame.bind(global) : null;
  const origCAF = global.cancelAnimationFrame ? global.cancelAnimationFrame.bind(global) : null;
  const origSetTimeout = global.setTimeout.bind(global);
  const origClearTimeout = global.clearTimeout.bind(global);
  const origSetInterval = global.setInterval.bind(global);
  const origClearInterval = global.clearInterval.bind(global);

  const activeRafs = new Set();
  const activeTimeouts = new Set();
  const activeIntervals = new Set();
  const trackedListeners = [];

  if (origRAF && origCAF) {
    global.requestAnimationFrame = function (cb) {
      if (destroyed || typeof cb !== 'function') return 0;
      let id = 0;
      id = origRAF(function (ts) {
        activeRafs.delete(id);
        if (!destroyed) cb(ts);
      });
      activeRafs.add(id);
      return id;
    };

    global.cancelAnimationFrame = function (id) {
      activeRafs.delete(id);
      return origCAF(id);
    };
  }

  global.setTimeout = function (fn, delay) {
    if (destroyed) return 0;
    const args = Array.prototype.slice.call(arguments, 2);
    let id = 0;
    id = origSetTimeout(function () {
      activeTimeouts.delete(id);
      if (!destroyed && typeof fn === 'function') fn.apply(global, args);
    }, delay);
    activeTimeouts.add(id);
    return id;
  };

  global.clearTimeout = function (id) {
    activeTimeouts.delete(id);
    return origClearTimeout(id);
  };

  global.setInterval = function (fn, delay) {
    if (destroyed) return 0;
    const args = Array.prototype.slice.call(arguments, 2);
    const id = origSetInterval(function () {
      if (!destroyed && typeof fn === 'function') fn.apply(global, args);
    }, delay);
    activeIntervals.add(id);
    return id;
  };

  global.clearInterval = function (id) {
    activeIntervals.delete(id);
    return origClearInterval(id);
  };

  const ETProto = global.EventTarget && global.EventTarget.prototype;
  const origAdd = ETProto ? ETProto.addEventListener : null;
  const origRemove = ETProto ? ETProto.removeEventListener : null;

  function captureFlag(options) {
    if (typeof options === 'boolean') return options;
    return Boolean(options && options.capture);
  }

  if (origAdd && origRemove) {
    ETProto.addEventListener = function (type, listener, options) {
      if (destroyed) return;
      if (listener) {
        trackedListeners.push({
          target: this,
          type,
          listener,
          capture: captureFlag(options)
        });
      }
      return origAdd.call(this, type, listener, options);
    };

    ETProto.removeEventListener = function (type, listener, options) {
      const cap = captureFlag(options);
      for (let i = trackedListeners.length - 1; i >= 0; i--) {
        const rec = trackedListeners[i];
        if (rec.target === this && rec.type === type && rec.listener === listener && rec.capture === cap) {
          trackedListeners.splice(i, 1);
          break;
        }
      }
      return origRemove.call(this, type, listener, options);
    };
  }

  function cleanup() {
    if (destroyed) return { alreadyCleaned: true };
    destroyed = true;

    const stats = {
      rafsCancelled: activeRafs.size,
      timeoutsCleared: activeTimeouts.size,
      intervalsCleared: activeIntervals.size,
      listenersRemoved: trackedListeners.length,
      canvasesReleased: 0
    };

    if (origCAF) {
      activeRafs.forEach((id) => {
        try { origCAF(id); } catch (_) {}
      });
    }
    activeRafs.clear();

    activeTimeouts.forEach((id) => {
      try { origClearTimeout(id); } catch (_) {}
    });
    activeTimeouts.clear();

    activeIntervals.forEach((id) => {
      try { origClearInterval(id); } catch (_) {}
    });
    activeIntervals.clear();

    if (origRemove) {
      for (let i = trackedListeners.length - 1; i >= 0; i--) {
        const rec = trackedListeners[i];
        try {
          origRemove.call(rec.target, rec.type, rec.listener, rec.capture);
        } catch (_) {}
      }
    }
    trackedListeners.length = 0;

    try {
      const canvases = document.querySelectorAll('canvas');
      canvases.forEach((c) => {
        c.width = 0;
        c.height = 0;
        stats.canvasesReleased += 1;
      });
    } catch (_) {}

    if (origRemove) {
      try {
        origRemove.call(global, 'message', onHostMessage, false);
        origRemove.call(global, 'pagehide', cleanup, false);
        origRemove.call(global, 'beforeunload', cleanup, false);
      } catch (_) {}
    }

    return stats;
  }

  function onHostMessage(event) {
    if (event.data && event.data.type === 'mathTool:cleanup') {
      cleanup();
    }
  }

  global.__mathToolCleanup = cleanup;

  if (origAdd) {
    origAdd.call(global, 'message', onHostMessage, false);
    origAdd.call(global, 'pagehide', cleanup, false);
    origAdd.call(global, 'beforeunload', cleanup, false);
  }
})(window);
