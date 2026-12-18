(function () {
  var STORAGE_KEY = "msw_state_v2";
  var SAVE_DAYS = 365;

  var statsBar = document.getElementById("statsBar");
  var statFastest = document.getElementById("statFastest");
  var statAverage = document.getElementById("statAverage");
  var statRunning = document.getElementById("statRunning");
  var statTotal = document.getElementById("statTotal");

  var timerArea = document.querySelector(".timer-area");
  var timerList = document.getElementById("timerList");
  var startBtn = document.getElementById("startBtn");
  var stopBtn = document.getElementById("stopBtn");

  var resetOverlay = document.getElementById("resetOverlay");
  var resetSlider = document.getElementById("resetSlider");
  var resetSliderLabel = document.getElementById("resetSliderLabel");
  var resetCancelBtn = document.getElementById("resetCancelBtn");

  var timers = [];
  var nextId = 1;
  var statsTapTimes = [];
  var resetDragActive = false;
  var resetDragPointerId = null;
  var resetDragStartX = 0;
  var resetDragRect = null;
  var resetProgress = 0;

  function toSafeInt(value, fallback) {
    var n = Number(value);
    if (!isFinite(n) || n < 0) {
      return fallback;
    }
    return Math.floor(n);
  }

  function formatDuration(ms) {
    var safe = Math.max(0, ms);
    var tenth = Math.floor(safe / 100) % 10;
    var secondsTotal = Math.floor(safe / 1000);
    var seconds = secondsTotal % 60;
    var minutesTotal = Math.floor(secondsTotal / 60);
    var minutes = minutesTotal % 60;
    var hours = Math.floor(minutesTotal / 60);

    if (hours > 0) {
      return pad2(hours) + ":" + pad2(minutes) + ":" + pad2(seconds) + "." + tenth;
    }
    if (minutesTotal > 0) {
      return pad2(minutesTotal) + ":" + pad2(seconds) + "." + tenth;
    }
    return String(secondsTotal) + "." + tenth;
  }

  function pad2(v) {
    return v < 10 ? "0" + v : String(v);
  }

  function tapFeedback(duration) {
    if (typeof navigator.vibrate === "function") {
      navigator.vibrate(duration);
    }
  }

  function setCookie(name, value, days) {
    var maxAge = days * 24 * 60 * 60;
    document.cookie =
      name +
      "=" +
      encodeURIComponent(value) +
      ";path=/;max-age=" +
      maxAge +
      ";SameSite=Lax";
  }

  function getCookie(name) {
    var search = name + "=";
    var parts = document.cookie.split(";");
    for (var i = 0; i < parts.length; i += 1) {
      var c = parts[i].trim();
      if (c.indexOf(search) === 0) {
        return decodeURIComponent(c.substring(search.length));
      }
    }
    return "";
  }

  function saveState() {
    var payload = {
      nextId: nextId,
      timers: timers.map(function (item) {
        return {
          id: item.id,
          startAt: item.startAt,
          stopAt: item.stopAt
        };
      })
    };
    var serialized = JSON.stringify(payload);
    setCookie(STORAGE_KEY, serialized, SAVE_DAYS);
    try {
      localStorage.setItem(STORAGE_KEY, serialized);
    } catch (error) {
      console.warn("Local storage save failed:", error);
    }
  }

  function loadState() {
    var raw = getCookie(STORAGE_KEY);
    if (!raw) {
      try {
        raw = localStorage.getItem(STORAGE_KEY) || "";
      } catch (error) {
        console.warn("Local storage read failed:", error);
        raw = "";
      }
    }
    if (!raw) {
      return;
    }
    try {
      var parsed = JSON.parse(raw);
      var parsedTimers = Array.isArray(parsed.timers) ? parsed.timers : [];
      timers = parsedTimers
        .map(function (item) {
          var startAt = toSafeInt(item.startAt, 0);
          var stopAt = item.stopAt === null || item.stopAt === undefined ? null : toSafeInt(item.stopAt, 0);
          if (!startAt) {
            return null;
          }
          if (stopAt !== null && stopAt < startAt) {
            return null;
          }
          return {
            id: toSafeInt(item.id, 0),
            startAt: startAt,
            stopAt: stopAt
          };
        })
        .filter(function (item) {
          return item !== null;
        });
      nextId = Math.max(toSafeInt(parsed.nextId, 1), findNextIdFromTimers());
    } catch (error) {
      timers = [];
      nextId = 1;
    }
  }

  function findNextIdFromTimers() {
    var maxId = 0;
    timers.forEach(function (item) {
      if (item.id > maxId) {
        maxId = item.id;
      }
    });
    return maxId + 1;
  }

  function createTimer() {
    timers.push({
      id: nextId,
      startAt: Date.now(),
      stopAt: null
    });
    nextId += 1;
    tapFeedback(8);
    renderAll();
    saveState();
    scrollListToBottom();
  }

  function stopOldestRunningTimer() {
    var oldest = timers.find(function (item) {
      return item.stopAt === null;
    });
    if (!oldest) {
      return;
    }
    oldest.stopAt = Date.now();
    tapFeedback(12);
    renderAll();
    saveState();
  }

  function stopSpecificTimer(id) {
    var timer = timers.find(function (item) {
      return item.id === id;
    });
    if (!timer || timer.stopAt !== null) {
      return;
    }
    timer.stopAt = Date.now();
    tapFeedback(12);
    renderAll();
    saveState();
  }

  function getDuration(item) {
    var end = item.stopAt === null ? Date.now() : item.stopAt;
    return Math.max(0, end - item.startAt);
  }

  function renderTimers() {
    timerList.innerHTML = "";

    timers.forEach(function (item) {
      var li = document.createElement("li");
      li.className = "timer-item " + (item.stopAt === null ? "running" : "stopped");
      li.dataset.timerId = String(item.id);

      if (item.stopAt === null) {
        var btn = document.createElement("button");
        btn.type = "button";
        btn.className = "timer-btn";
        btn.textContent = formatDuration(getDuration(item));
        btn.addEventListener("click", function () {
          stopSpecificTimer(item.id);
        });
        li.appendChild(btn);
      } else {
        var label = document.createElement("strong");
        label.className = "timer-label";
        label.textContent = formatDuration(getDuration(item));
        li.appendChild(label);
      }
      timerList.appendChild(li);
    });
  }

  function renderStats() {
    var stoppedDurations = timers
      .filter(function (item) {
        return item.stopAt !== null;
      })
      .map(function (item) {
        return item.stopAt - item.startAt;
      });

    var runningCount = timers.filter(function (item) {
      return item.stopAt === null;
    }).length;

    var fastest = stoppedDurations.length ? Math.min.apply(null, stoppedDurations) : null;
    var average = stoppedDurations.length
      ? stoppedDurations.reduce(function (sum, cur) {
          return sum + cur;
        }, 0) / stoppedDurations.length
      : null;

    statFastest.textContent = fastest === null ? "--.-" : formatDuration(fastest);
    statAverage.textContent = average === null ? "--.-" : formatDuration(average);
    statRunning.textContent = String(runningCount);
    statTotal.textContent = String(timers.length);
  }

  function renderAll() {
    renderTimers();
    renderStats();
  }

  function updateLiveTimes() {
    var runningNodes = timerList.querySelectorAll(".timer-item.running");
    for (var i = 0; i < runningNodes.length; i += 1) {
      var node = runningNodes[i];
      var id = Number(node.dataset.timerId);
      var timer = timers.find(function (item) {
        return item.id === id;
      });
      if (!timer || timer.stopAt !== null) {
        continue;
      }
      var btn = node.querySelector(".timer-btn");
      if (btn) {
        btn.textContent = formatDuration(getDuration(timer));
      }
    }
  }

  function showResetOverlay() {
    setResetProgress(0);
    resetOverlay.classList.remove("hidden");
    resetOverlay.setAttribute("aria-hidden", "false");
    requestAnimationFrame(function () {
      resetSlider.focus();
    });
  }

  function hideResetOverlay() {
    var activeElement = document.activeElement;
    if (resetOverlay.contains(activeElement)) {
      activeElement.blur();
    }
    finishResetDrag();
    resetOverlay.classList.add("hidden");
    resetOverlay.setAttribute("aria-hidden", "true");
    setResetProgress(0);
  }

  function setResetProgress(progress) {
    resetProgress = Math.max(0, Math.min(1, progress));
    var percent = Math.round(resetProgress * 100);
    resetSlider.style.setProperty("--reset-progress", resetProgress.toFixed(4));
    resetSlider.style.setProperty(
      "--reset-thumb-x",
      Math.max(0, resetProgress * (resetSlider.clientWidth - 58)) + "px"
    );
    resetSlider.setAttribute("aria-valuenow", String(percent));
    if (resetProgress >= 0.96) {
      resetSliderLabel.textContent = "Loslassen zum Zurücksetzen";
      resetSlider.setAttribute("aria-valuetext", "Loslassen zum Zurücksetzen");
    } else if (resetProgress >= 0.6) {
      resetSliderLabel.textContent = "Fast geschafft";
      resetSlider.setAttribute("aria-valuetext", percent + " Prozent geschoben");
    } else if (resetProgress > 0.08) {
      resetSliderLabel.textContent = "Weiterziehen";
      resetSlider.setAttribute("aria-valuetext", percent + " Prozent geschoben");
    } else {
      resetSliderLabel.textContent = "Zum Zurücksetzen schieben";
      resetSlider.setAttribute("aria-valuetext", "Zum Zurücksetzen von links nach rechts schieben");
    }
  }

  function beginResetDrag(event) {
    if (event.button !== undefined && event.button !== 0) {
      return;
    }

    var rect = resetSlider.getBoundingClientRect();
    var startOffset = event.clientX - rect.left;
    var startZone = Math.min(84, rect.width * 0.28);
    if (startOffset < 0 || startOffset > startZone) {
      event.preventDefault();
      return;
    }

    event.preventDefault();
    resetDragActive = true;
    resetDragPointerId = event.pointerId;
    resetDragStartX = event.clientX;
    resetDragRect = rect;
    resetSlider.classList.add("dragging");
    resetSlider.setPointerCapture(event.pointerId);
    setResetProgress(0);
  }

  function moveResetDrag(event) {
    if (!resetDragActive || event.pointerId !== resetDragPointerId || !resetDragRect) {
      return;
    }
    event.preventDefault();
    var thumbCenter = 31;
    var travel = Math.max(1, resetDragRect.width - 58);
    var progress = (event.clientX - resetDragRect.left - thumbCenter) / travel;
    setResetProgress(progress);
  }

  function finishResetDrag(event) {
    if (!resetDragActive) {
      return;
    }
    var pointerId = resetDragPointerId;
    var completed =
      event &&
      event.pointerId === pointerId &&
      event.clientX - resetDragStartX >= resetDragRect.width * 0.7 &&
      resetProgress >= 0.96;

    resetDragActive = false;
    resetDragPointerId = null;
    resetDragRect = null;
    resetSlider.classList.remove("dragging");
    if (resetSlider.hasPointerCapture(pointerId)) {
      resetSlider.releasePointerCapture(pointerId);
    }

    if (completed) {
      resetAll();
      hideResetOverlay();
    } else {
      setResetProgress(0);
    }
  }

  function resetAll() {
    timers = [];
    nextId = 1;
    tapFeedback([15, 35, 15]);
    renderAll();
    saveState();
  }

  function handleStatsTap() {
    var now = Date.now();
    statsTapTimes = statsTapTimes.filter(function (t) {
      return now - t < 1200;
    });
    statsTapTimes.push(now);
    if (statsTapTimes.length >= 3) {
      statsTapTimes = [];
      showResetOverlay();
    }
  }

  function scrollListToBottom() {
    requestAnimationFrame(function () {
      timerArea.scrollTop = timerArea.scrollHeight;
    });
  }

  startBtn.addEventListener("click", createTimer);
  stopBtn.addEventListener("click", stopOldestRunningTimer);

  statsBar.addEventListener("click", handleStatsTap);

  resetOverlay.addEventListener("click", function (event) {
    if (event.target === resetOverlay) {
      hideResetOverlay();
    }
  });

  resetCancelBtn.addEventListener("click", hideResetOverlay);
  resetSlider.addEventListener("pointerdown", beginResetDrag);
  resetSlider.addEventListener("pointermove", moveResetDrag);
  resetSlider.addEventListener("pointerup", finishResetDrag);
  resetSlider.addEventListener("pointercancel", function () {
    finishResetDrag();
  });

  resetSlider.addEventListener("keydown", function (event) {
    if (event.key === "Escape") {
      hideResetOverlay();
      return;
    }
    if (event.key === "Home" || event.key === "ArrowLeft") {
      event.preventDefault();
      setResetProgress(Math.max(0, resetProgress - 0.1));
      return;
    }
    if (event.key === "ArrowRight") {
      event.preventDefault();
      setResetProgress(Math.min(1, resetProgress + 0.1));
      return;
    }
    if (event.key === "Enter" && resetProgress >= 0.96) {
      event.preventDefault();
      resetAll();
      hideResetOverlay();
    }
  });

  loadState();
  renderAll();
  scrollListToBottom();
  setInterval(updateLiveTimes, 100);

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", function () {
      navigator.serviceWorker.register("sw.js");
    });
  }
})();
