import {
  createNuanceConversation,
  ApiError,
  ActiveSessionError,
  JoinTimeoutError,
  LegalRequiredError,
  MaintenanceError,
  MediaAccessError,
  PolicyCurfewError,
  WebRTCUnavailableError,
} from "@nuancelabs/js-sdk";

const $ = (id) => document.getElementById(id);
const els = {
  status: $("status"),
  video: $("avatarVideo"),
  audio: $("avatarAudio"),
  placeholder: $("placeholder"),
  speaking: $("speaking"),
  transcript: $("transcript"),
  emptyNote: $("emptyNote"),
  start: $("startBtn"),
  mute: $("muteBtn"),
  end: $("endBtn"),
  timer: $("timer"),
};

let conversation = null;
let unsubscribers = [];
let micMuted = false;
let countdown = null;

// ---------- small UI helpers ----------

function setStatus(text, tone = "idle") {
  els.status.textContent = text;
  els.status.dataset.tone = tone;
}

function setButtons(live) {
  els.start.disabled = live;
  els.mute.disabled = !live;
  els.end.disabled = !live;
  if (!live) {
    micMuted = false;
    els.mute.textContent = "Mute mic";
  }
}

function scrollTranscript() {
  els.transcript.scrollTop = els.transcript.scrollHeight;
}

function addNote(text) {
  els.emptyNote?.remove();
  const p = document.createElement("p");
  p.className = "line note";
  p.textContent = text;
  els.transcript.appendChild(p);
  scrollTranscript();
}

// One bubble per turn. A new bubble starts when the speaker changes.
let current = { who: null, el: null, textEl: null };

function bubbleFor(who) {
  if (current.who === who && current.el) return current;
  els.emptyNote?.remove();
  const el = document.createElement("div");
  el.className = `line ${who}`;
  const label = document.createElement("span");
  label.className = "who";
  label.textContent = who === "you" ? "You" : "Them";
  const textEl = document.createElement("span");
  el.append(label, textEl);
  els.transcript.appendChild(el);
  current = { who, el, textEl };
  return current;
}

function endTurn() {
  current = { who: null, el: null, textEl: null };
}

function startCountdown(seconds) {
  clearInterval(countdown);
  let left = Math.max(0, Math.floor(seconds));
  const draw = () => {
    const m = Math.floor(left / 60);
    const s = String(left % 60).padStart(2, "0");
    els.timer.textContent = `${m}:${s} left`;
  };
  draw();
  countdown = setInterval(() => {
    left = Math.max(0, left - 1);
    draw();
    if (left === 0) clearInterval(countdown);
  }, 1000);
}

function stopCountdown() {
  clearInterval(countdown);
  countdown = null;
  els.timer.textContent = "";
}

// ---------- the conversation ----------

async function fetchToken() {
  const response = await fetch("/api/nuance-token", { method: "POST" });
  const text = await response.text();
  if (!response.ok) throw new Error(text || `Token request failed (${response.status}).`);
  return JSON.parse(text).token;
}

function explainEnd(event) {
  switch (event.reason) {
    case "time-limit":
      return "The session reached its time limit.";
    case "policy-violation":
      return "Nuance Labs ended the session because its safety filter flagged something. Too many of these will pause new sessions for a while.";
    case "refused":
      return `The session couldn't start. ${event.message || event.error?.message || ""}`.trim();
    case "connection-lost":
      return "The connection dropped.";
    default:
      return event.endReason === "end_call" ? "They said goodbye and hung up." : "The conversation ended.";
  }
}

function friendlyError(error) {
  if (error instanceof MediaAccessError) {
    if (error.reason === "permission-denied") return "The browser blocked the microphone. Click the lock icon in the address bar, allow the microphone, and try again.";
    if (error.reason === "device-not-found") return "No microphone was found.";
    if (error.reason === "device-in-use") return "Another app is using the microphone. Close it and try again.";
    return "Couldn't open the microphone.";
  }
  if (error instanceof PolicyCurfewError) return error.message || "New sessions are paused for a while after safety flags. Try again later.";
  if (error instanceof LegalRequiredError) return "Your Nuance Labs account still needs to accept their API terms. Log into their site and accept them, then try again.";
  if (error instanceof MaintenanceError) return error.message;
  if (error instanceof ActiveSessionError) return "Another session is still open. Wait a minute, or end it, and try again.";
  if (error instanceof JoinTimeoutError) return "The call couldn't connect. A VPN or privacy extension may be blocking it.";
  if (error instanceof WebRTCUnavailableError) return "This browser can't make live calls. Try Chrome, Edge, or Safari.";
  if (error instanceof ApiError) {
    if (error.status === 429) return "You've used up today's credits on Nuance Labs.";
    if (error.status === 401) return "Nuance Labs didn't accept the key. Double-check the key in your .env file.";
    return `Nuance Labs returned an error (${error.status}).`;
  }
  return error?.message || "Something went wrong.";
}

function handleInterfaceEvent(event) {
  switch (event.type) {
    case "session.input_transcript.delta": {
      const b = bubbleFor("you");
      b.textEl.textContent += String(event.delta ?? "");
      scrollTranscript();
      break;
    }
    case "session.input_transcript.done": {
      // The full text of what you said this turn (may correct the live pieces).
      const full = event.transcript ?? event.text;
      if (typeof full === "string" && full.trim()) {
        bubbleFor("you").textEl.textContent = full;
      }
      endTurn();
      break;
    }
    case "session.output_transcript.delta": {
      const b = bubbleFor("them");
      b.textEl.textContent += String(event.delta ?? "");
      scrollTranscript();
      break;
    }
    case "session.output_audio.done": {
      endTurn();
      break;
    }
    case "error": {
      console.warn("[nuance] interface error", event);
      break;
    }
    default:
      break;
  }
}

function handleChange(event) {
  switch (event.type) {
    case "state-changed":
      if (event.state === "connecting") setStatus("Connecting…", "busy");
      if (event.state === "queued") setStatus("Waiting for a slot…", "busy");
      if (event.state === "connected") setStatus("Live", "live");
      if (event.state === "disconnected" || event.state === "failed") cleanup();
      break;
    case "avatar-preparing":
      setStatus("Getting ready…", "busy");
      break;
    case "join-slow":
      addNote("Still connecting. If this keeps going, a VPN or browser extension might be blocking the call.");
      break;
    case "tracks-changed":
      conversation.avatar.videoTrack?.attach(els.video);
      conversation.avatar.audioTrack?.attach(els.audio);
      break;
    case "avatar-presented":
      els.placeholder.hidden = true;
      // Have them open the conversation instead of waiting in silence.
      conversation
        .sendInterfaceEvent({
          type: "response.create",
          response: { instructions: "Give a short, relaxed greeting and ask what's on their mind tonight." },
        })
        .catch((e) => console.warn("[nuance] greeting failed", e));
      break;
    case "speaking-changed":
      if (event.participant === "avatar") els.speaking.hidden = !event.isSpeaking;
      break;
    case "mic-silent-changed":
      if (event.silent) addNote("No sound is reaching the call from your microphone. Check your mic settings.");
      break;
    case "time-remaining":
      startCountdown(event.secondsRemaining);
      break;
    case "session-ended":
      addNote(explainEnd(event));
      break;
    default:
      break;
  }
}

function cleanup() {
  unsubscribers.forEach((off) => off());
  unsubscribers = [];
  els.placeholder.hidden = false;
  els.speaking.hidden = true;
  try { els.video.srcObject = null; } catch {}
  stopCountdown();
  endTurn();
  setButtons(false);
  if (els.status.dataset.tone !== "error") setStatus("Ready");
  conversation = null;
}

async function start() {
  setButtons(true);
  els.end.disabled = false;
  setStatus("Starting…", "busy");

  conversation = createNuanceConversation({
    token: fetchToken,
    mediaDevices: { cameraEnabled: false }, // voice only
  });

  unsubscribers.push(conversation.onChange(handleChange));
  unsubscribers.push(conversation.onInterfaceEvent(handleInterfaceEvent));

  try {
    await conversation.connect();
  } catch (error) {
    console.error(error);
    setStatus("Couldn't start", "error");
    addNote(friendlyError(error));
    cleanup();
  }
}

async function end() {
  els.end.disabled = true;
  try {
    await conversation?.disconnect();
  } catch (error) {
    console.warn(error);
  }
  cleanup();
}

async function toggleMute() {
  if (!conversation) return;
  try {
    if (micMuted) {
      await conversation.user.unmuteAudio();
      micMuted = false;
      els.mute.textContent = "Mute mic";
    } else {
      await conversation.user.muteAudio();
      micMuted = true;
      els.mute.textContent = "Unmute mic";
    }
  } catch (error) {
    console.warn(error);
  }
}

els.start.addEventListener("click", start);
els.end.addEventListener("click", end);
els.mute.addEventListener("click", toggleMute);
window.addEventListener("beforeunload", () => conversation?.disconnect());
