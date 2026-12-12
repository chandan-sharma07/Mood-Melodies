import { useState, useEffect, useRef, useCallback, useContext } from "react";
import axios from "axios";
import { SongContext } from "./song.context.js";
import { AuthContext } from "../auth/auth.context.js";
import { API_BASE } from "../shared/utils/apiBase.js";
import { MoodEngine } from "../expression/utils/moodEngine.js";
import {
  getInitialCameraEnabled,
  saveCameraEnabled,
} from "../expression/utils/cameraConsent.js";
import {
  computeEndedBy,
  addToQueue,
  loadQueue,
  saveQueue,
  flushUserQueue,
} from "./utils/eventQueue.js";

const dispatchRequest = async (url, method, data, userId) => {
  try {
    const res = await axios({
      url: `${API_BASE}${url}`,
      method,
      data,
      withCredentials: true,
    });
    return res.data;
  } catch (err) {
    console.warn(`Request to ${url} failed, enqueueing to localStorage:`, err);
    if (userId) {
      const currentQ = loadQueue();
      const updatedQ = addToQueue(currentQ, { userId, url, method, data });
      saveQueue(undefined, updatedQ);
    }
    return null;
  }
};

const flushQueue = async (userId) => {
  await flushUserQueue({
    userId,
    sendRequest: (item) =>
      axios({
        url: `${API_BASE}${item.url}`,
        method: item.method,
        data: item.data,
        withCredentials: true,
      }),
  });
};

export const SongContextProvider = ({ children }) => {
  const { user } = useContext(AuthContext);
  const userId = user?._id || user?.id || null;
  const userIdRef = useRef(userId);

  useEffect(() => {
    userIdRef.current = userId;
  }, [userId]);

  const [songs, setSongs] = useState([]);
  const [currentSong, setCurrentSong] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);
  const [currentMood, setCurrentMoodState] = useState("happy");
  const [lastCameraMoodId, setLastCameraMoodId] = useState(null);
  const [retryCount, setRetryCount] = useState(0);

  // Persistent audio playback controller (survives route navigation)
  const audioRef = useRef(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolumeState] = useState(1);
  const [muted, setMutedState] = useState(false);
  const [playbackError, setPlaybackError] = useState(null);

  // States for Settings and History
  const [autoplayEnabled, setAutoplayEnabled] = useState(true);
  const [moodHistory, setMoodHistory] = useState([]);
  const [listeningHistory, setListeningHistory] = useState([]);
  const [sensitivity, setSensitivity] = useState(60);

  const defaultTz =
    typeof Intl !== "undefined" && Intl.DateTimeFormat
      ? Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"
      : "UTC";

  const [cameraEnabled, setCameraEnabledState] = useState(() =>
    getInitialCameraEnabled()
  );

  const [timezone, setTimezoneState] = useState(() => {
    try {
      return localStorage.getItem("mm_timezone") || defaultTz;
    } catch {
      return defaultTz;
    }
  });

  const setCameraEnabled = useCallback((val) => {
    const next = Boolean(val);
    setCameraEnabledState(next);
    saveCameraEnabled(next);
  }, []);

  const setTimezone = useCallback((tz) => {
    setTimezoneState(tz);
    try {
      localStorage.setItem("mm_timezone", tz);
    } catch {
      // ignore storage errors
    }
  }, []);

  const moodEngineRef = useRef(
    new MoodEngine({ sensitivity: 60, initialMood: "happy" })
  );

  // Play event tracking refs
  const activePlayEventIdRef = useRef(null);
  const activeTrackRef = useRef(null);
  const secondsListenedRef = useRef(0);
  const durationRef = useRef(0);
  const hasLoadedSongsRef = useRef(false);
  const currentMoodRef = useRef(currentMood);
  const currentSongRef = useRef(currentSong);
  const lastCameraMoodIdRef = useRef(null);

  useEffect(() => {
    currentMoodRef.current = currentMood;
  }, [currentMood]);

  useEffect(() => {
    currentSongRef.current = currentSong;
  }, [currentSong]);

  // Ensure Audio instance exists on client
  useEffect(() => {
    if (!audioRef.current && typeof Audio !== "undefined") {
      audioRef.current = new Audio();
    }
  }, []);

  // Sync sensitivity into moodEngine
  useEffect(() => {
    moodEngineRef.current.setSensitivity(sensitivity);
  }, [sensitivity]);

  // Flush offline queue on login/mount and fetch initial histories
  useEffect(() => {
    if (!userId) {
      hasLoadedSongsRef.current = false;
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.removeAttribute("src");
      }
      let cancelled = false;
      Promise.resolve().then(() => {
        if (cancelled) return;
        setSongs([]);
        setCurrentSong(null);
        setPlaying(false);
        setMoodHistory([]);
        setListeningHistory([]);
        lastCameraMoodIdRef.current = null;
        setLastCameraMoodId(null);
        setError(null);
        setLoading(false);
      });
      return () => {
        cancelled = true;
      };
    }

    flushQueue(userId);

    // Fetch recent mood history
    axios
      .get(`${API_BASE}/api/events/history?type=mood&limit=7`, {
        withCredentials: true,
      })
      .then((res) => {
        if (res.data?.events) {
          setMoodHistory(
            res.data.events.map((e) => ({
              mood: e.mood,
              source: e.source,
              time: new Date(e.createdAt),
            }))
          );
        }
      })
      .catch(() => {});

    // Fetch recent listening history
    axios
      .get(`${API_BASE}/api/events/history?type=play&limit=5`, {
        withCredentials: true,
      })
      .then((res) => {
        if (res.data?.events) {
          setListeningHistory(
            res.data.events.map((e) => ({
              song: {
                title: e.title,
                artist: e.artist,
              },
              time: new Date(e.startedAt),
            }))
          );
        }
      })
      .catch(() => {});

    const handleOnline = () => flushQueue(userIdRef.current);
    window.addEventListener("online", handleOnline);
    return () => window.removeEventListener("online", handleOnline);
  }, [userId]);

  // Update current playback time from PlayerCard
  const updatePlaybackTime = useCallback((seconds, dur) => {
    secondsListenedRef.current = seconds;
    if (dur) durationRef.current = dur;
  }, []);

  // End active play event
  const endActivePlay = useCallback((reason = "switched") => {
    const playId = activePlayEventIdRef.current;
    if (!playId) return;

    const secondsListened = Math.round(secondsListenedRef.current || 0);
    const endedBy = computeEndedBy(reason, secondsListened);

    activePlayEventIdRef.current = null;
    const endedTrack = activeTrackRef.current;
    activeTrackRef.current = null;
    secondsListenedRef.current = 0;

    dispatchRequest(
      `/api/events/play/${playId}/end`,
      "post",
      {
        secondsListened,
        endedBy,
      },
      userIdRef.current
    );

    if (endedTrack) {
      setListeningHistory((prev) =>
        [{ song: endedTrack, time: new Date() }, ...prev].slice(0, 5)
      );
    }
  }, []);

  const endActivePlayRef = useRef(endActivePlay);
  useEffect(() => {
    endActivePlayRef.current = endActivePlay;
  }, [endActivePlay]);

  // Handle pagehide for beacon unload
  useEffect(() => {
    const handlePageHide = () => {
      const playId = activePlayEventIdRef.current;
      if (!playId) return;

      const secondsListened = Math.round(secondsListenedRef.current || 0);
      const url = `${API_BASE}/api/events/play/${playId}/end`;
      const payload = JSON.stringify({
        secondsListened,
        endedBy: "closed",
      });

      if (navigator.sendBeacon) {
        const blob = new Blob([payload], { type: "application/json" });
        navigator.sendBeacon(url, blob);
      }
    };

    window.addEventListener("pagehide", handlePageHide);
    return () => window.removeEventListener("pagehide", handlePageHide);
  }, []);

  // Apply mood change and log it to backend (never on page load)
  const applyMoodChange = useCallback((newMood, source = "camera") => {
    if (!newMood || currentMoodRef.current === newMood) return;

    currentMoodRef.current = newMood;
    setCurrentMoodState(newMood);
    lastCameraMoodIdRef.current = null;
    setLastCameraMoodId(null);

    setMoodHistory((prev) =>
      [{ mood: newMood, source, time: new Date() }, ...prev].slice(0, 7)
    );

    dispatchRequest(
      "/api/events/mood",
      "post",
      { mood: newMood, source },
      userIdRef.current
    ).then((res) => {
      if (
        source === "camera" &&
        res?._id &&
        currentMoodRef.current === newMood
      ) {
        lastCameraMoodIdRef.current = res._id;
        setLastCameraMoodId(res._id);
      }
    });
  }, []);

  // Process sample from camera (~5 fps)
  const processFaceDetection = useCallback(
    (label) => {
      const result = moodEngineRef.current.processSample(label);
      if (result.changed) {
        applyMoodChange(result.mood, "camera");
      }
      return result;
    },
    [applyMoodChange]
  );

  // Manual override (bypasses cooldown)
  const manualSetMood = useCallback(
    (mood) => {
      const result = moodEngineRef.current.manualOverride(mood);
      if (result.changed) {
        applyMoodChange(result.mood, "manual");
      }
    },
    [applyMoodChange]
  );

  // Correct the last camera-detected mood event, then apply manual override
  const correctCurrentMood = useCallback(
    (mood) => {
      if (!mood) return;
      const moodEventId = lastCameraMoodIdRef.current;
      if (moodEventId) {
        lastCameraMoodIdRef.current = null;
        setLastCameraMoodId(null);
        dispatchRequest(
          `/api/events/mood/${moodEventId}/correct`,
          "patch",
          { mood },
          userIdRef.current
        );
      }
      manualSetMood(mood);
    },
    [manualSetMood]
  );

  const setCurrentMood = manualSetMood;

  const retrySongs = useCallback(() => {
    setRetryCount((c) => c + 1);
  }, []);

  // Fetch playlist for current mood (backend only, no placeholder tracks)
  useEffect(() => {
    if (!userId) {
      return undefined;
    }

    let isCancelled = false;

    const fetchSongs = async () => {
      setError(null);
      if (!hasLoadedSongsRef.current) {
        setLoading(true);
      } else {
        setRefreshing(true);
      }

      try {
        const response = await axios.get(
          `${API_BASE}/api/songs/stream?mood=${encodeURIComponent(currentMood)}`,
          { withCredentials: true }
        );

        if (isCancelled) return;

        if (Array.isArray(response.data) && response.data.length > 0) {
          const trackList = response.data;
          hasLoadedSongsRef.current = true;
          setSongs(trackList);
          setCurrentSong((prev) => {
            const stillInList = trackList.find((s) => s._id === prev?._id);
            return stillInList || trackList[0];
          });
        } else {
          if (audioRef.current) {
            audioRef.current.pause();
            audioRef.current.removeAttribute("src");
          }
          setSongs([]);
          setCurrentSong(null);
          setPlaying(false);
          setError("Songs are unavailable right now.");
        }
      } catch (err) {
        if (isCancelled) return;
        if (audioRef.current) {
          audioRef.current.pause();
          audioRef.current.removeAttribute("src");
        }
        setSongs([]);
        setCurrentSong(null);
        setPlaying(false);
        setError(
          err?.response?.data?.message || "Songs are unavailable right now."
        );
      } finally {
        if (!isCancelled) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    };

    Promise.resolve().then(() => {
      if (!isCancelled) {
        fetchSongs();
      }
    });

    return () => {
      isCancelled = true;
    };
  }, [userId, currentMood, retryCount]);

  // Track Start of Song
  const currentSongId = currentSong?._id || null;
  useEffect(() => {
    const song = currentSongRef.current;
    if (!currentSongId || !song || !userIdRef.current) return;

    endActivePlayRef.current("switched");

    activeTrackRef.current = song;
    secondsListenedRef.current = 0;

    dispatchRequest(
      "/api/events/play",
      "post",
      {
        trackId: song._id,
        title: song.title,
        artist: song.artist || "Unknown",
        mood: song.mood || currentMoodRef.current,
        durationSeconds: Math.round(durationRef.current || 0),
      },
      userIdRef.current
    ).then((res) => {
      if (res?._id) {
        activePlayEventIdRef.current = res._id;
      }
    });
  }, [currentSongId]);

  const playSong = useCallback(
    (songId) => {
      const song = songs.find((s) => s._id === songId);
      if (song) {
        endActivePlay("switched");
        setCurrentSong(song);
      }
    },
    [songs, endActivePlay]
  );

  const playNext = useCallback(
    (reason = "next") => {
      if (!songs.length) return;
      endActivePlay(reason);
      const currentIndex = songs.findIndex((s) => s._id === currentSong?._id);
      const nextIndex =
        currentIndex >= 0 ? (currentIndex + 1) % songs.length : 0;
      setCurrentSong(songs[nextIndex]);
    },
    [songs, currentSong, endActivePlay]
  );

  const playPrev = useCallback(
    (reason = "prev") => {
      if (!songs.length) return;
      endActivePlay(reason);
      const currentIndex = songs.findIndex((s) => s._id === currentSong?._id);
      const prevIndex =
        currentIndex >= 0
          ? (currentIndex - 1 + songs.length) % songs.length
          : songs.length - 1;
      setCurrentSong(songs[prevIndex]);
    },
    [songs, currentSong, endActivePlay]
  );

  // Sync volume & muted states with audio element
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.volume = volume;
    audio.muted = muted;
  }, [volume, muted]);

  // Audio track playback & events
  const currentSongUrl = currentSong?.url || null;
  useEffect(() => {
    if (!audioRef.current && typeof Audio !== "undefined") {
      audioRef.current = new Audio();
    }
    const audio = audioRef.current;
    if (!audio || !currentSongUrl) return undefined;

    let cancelled = false;
    audio.pause();
    audio.src = currentSongUrl;
    audio.currentTime = 0;

    Promise.resolve().then(() => {
      if (cancelled) return;
      setPlaybackError(null);
      setCurrentTime(0);
      setDuration(0);
    });

    const onLoaded = () => {
      const dur = audio.duration || 0;
      if (!isNaN(dur) && dur > 0) {
        setDuration(dur);
        durationRef.current = dur;
      }

      if (autoplayEnabled) {
        audio.play().catch((err) => {
          console.warn("Autoplay blocked by browser policy:", err);
          setPlaying(false);
        });
      }
    };

    const onTimeUpdate = () => {
      setCurrentTime(audio.currentTime);
      secondsListenedRef.current = audio.currentTime;
      if (audio.duration) durationRef.current = audio.duration;
    };

    const onPlay = () => {
      setPlaying(true);
      setPlaybackError(null);
    };

    const onPause = () => {
      setPlaying(false);
    };

    const onEnded = () => {
      setPlaying(false);
      playNext("completed");
    };

    const onError = () => {
      console.warn("Audio loading error for URL:", currentSongUrl);
      setPlaying(false);
      setPlaybackError(
        "Audio track could not be loaded. Click next or choose another track."
      );
    };

    audio.addEventListener("loadedmetadata", onLoaded);
    audio.addEventListener("canplay", onLoaded);
    audio.addEventListener("timeupdate", onTimeUpdate);
    audio.addEventListener("play", onPlay);
    audio.addEventListener("pause", onPause);
    audio.addEventListener("ended", onEnded);
    audio.addEventListener("error", onError);

    audio.load();

    return () => {
      cancelled = true;
      audio.removeEventListener("loadedmetadata", onLoaded);
      audio.removeEventListener("canplay", onLoaded);
      audio.removeEventListener("timeupdate", onTimeUpdate);
      audio.removeEventListener("play", onPlay);
      audio.removeEventListener("pause", onPause);
      audio.removeEventListener("ended", onEnded);
      audio.removeEventListener("error", onError);
    };
  }, [currentSongId, currentSongUrl, autoplayEnabled, playNext]);

  const togglePlay = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || !currentSongUrl) return;
    setPlaybackError(null);

    if (audio.paused) {
      if (!audio.src || audio.src === window.location.href || audio.error) {
        audio.src = currentSongUrl;
        audio.load();
      }
      audio
        .play()
        .then(() => {
          setPlaying(true);
          setPlaybackError(null);
        })
        .catch((err) => {
          console.warn("Play failed:", err);
          setPlaying(false);
          setPlaybackError("Click to interact with page to allow audio playback.");
        });
    } else {
      audio.pause();
      setPlaying(false);
    }
  }, [currentSongUrl]);

  const seekTo = useCallback((seconds) => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.currentTime = seconds;
    setCurrentTime(seconds);
    secondsListenedRef.current = seconds;
  }, []);

  const handleVolume = useCallback(
    (val) => {
      setVolumeState(val);
      if (val === 0) setMutedState(true);
      else if (muted) setMutedState(false);
    },
    [muted]
  );

  const toggleMute = useCallback(() => {
    setMutedState((prev) => !prev);
  }, []);

  return (
    <SongContext.Provider
      value={{
        songs,
        currentSong,
        loading,
        refreshing,
        error,
        retrySongs,
        playing,
        currentTime,
        duration,
        volume,
        muted,
        playbackError,
        togglePlay,
        seekTo,
        setVolume: handleVolume,
        toggleMute,
        playSong,
        playNext,
        playPrev,
        updatePlaybackTime,
        setCurrentMood,
        manualSetMood,
        correctCurrentMood,
        lastCameraMoodId,
        processFaceDetection,
        currentMood,
        autoplayEnabled,
        setAutoplayEnabled,
        moodHistory,
        listeningHistory,
        sensitivity,
        setSensitivity,
        cameraEnabled,
        setCameraEnabled,
        timezone,
        setTimezone,
      }}
    >
      {children}
    </SongContext.Provider>
  );
};
