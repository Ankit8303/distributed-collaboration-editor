import * as Y from "yjs";
import {
  Awareness,
  encodeAwarenessUpdate,
  applyAwarenessUpdate,
  removeAwarenessStates,
} from "y-protocols/awareness";

const REMOTE_ORIGIN = "supabase-realtime-remote";
const DB_LOAD_ORIGIN = "supabase-db-load";
const PERSIST_DEBOUNCE_MS = 2000;

export function uint8ToBase64(bytes) {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function base64ToUint8(base64) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Real-time Yjs + Awareness provider over Supabase Realtime Broadcast.
 * Allows live multi-user sync on Vercel without a separate WebSocket server.
 */
export class SupabaseYjsProvider {
  constructor({
    supabase,
    name,
    document,
    canPersist = () => false,
    onStatus,
    onConnect,
    onSynced,
    onDisconnect,
  }) {
    this.supabase = supabase;
    this.name = name;
    this.document = document;
    this.canPersist = typeof canPersist === "function" ? canPersist : () => Boolean(canPersist);
    this.awareness = new Awareness(document);
    this.listeners = new Map();
    this.status = "connecting";
    this.isSynced = false;
    this.destroyed = false;
    this.dirty = false;
    this.persistTimer = null;
    this.peerClientIds = new Set();

    if (onStatus) this.on("status", onStatus);
    if (onConnect) this.on("connect", onConnect);
    if (onSynced) this.on("synced", onSynced);
    if (onDisconnect) this.on("disconnect", onDisconnect);

    this.handleDocUpdate = this.handleDocUpdate.bind(this);
    this.handleAwarenessUpdate = this.handleAwarenessUpdate.bind(this);
    this.handleBeforeUnload = this.handleBeforeUnload.bind(this);

    this.document.on("update", this.handleDocUpdate);
    this.awareness.on("update", this.handleAwarenessUpdate);
    if (typeof window !== "undefined") {
      window.addEventListener("beforeunload", this.handleBeforeUnload);
    }

    this.connectChannel();
  }

  on(event, fn) {
    if (typeof fn !== "function") return;
    if (!this.listeners.has(event)) {
      this.listeners.set(event, new Set());
    }
    this.listeners.get(event).add(fn);
  }

  off(event, fn) {
    this.listeners.get(event)?.delete(fn);
  }

  emit(event, payload) {
    this.listeners.get(event)?.forEach((fn) => {
      try {
        fn(payload);
      } catch {
        // ignore listener errors
      }
    });
  }

  connectChannel() {
    if (!this.supabase?.channel || this.destroyed) return;

    this.setStatus("connecting");
    const channelName = `codraft-yjs-${this.name}`;
    const channel = this.supabase.channel(channelName, {
      config: {
        broadcast: { self: false },
      },
    });

    this.channel = channel;

    channel
      .on("broadcast", { event: "yjs-update" }, ({ payload }) => {
        if (!payload?.update || payload.sender === this.awareness.clientID) return;
        try {
          Y.applyUpdate(this.document, base64ToUint8(payload.update), REMOTE_ORIGIN);
        } catch {
          // ignore malformed updates
        }
      })
      .on("broadcast", { event: "yjs-sync-req" }, ({ payload }) => {
        if (!payload || payload.sender === this.awareness.clientID) return;
        try {
          const sv = payload.stateVector ? base64ToUint8(payload.stateVector) : undefined;
          const diff = Y.encodeStateAsUpdate(this.document, sv);
          this.sendBroadcast("yjs-sync-res", {
            sender: this.awareness.clientID,
            target: payload.sender,
            update: uint8ToBase64(diff),
          });
          this.broadcastFullAwareness();
        } catch {
          // ignore sync response errors
        }
      })
      .on("broadcast", { event: "yjs-sync-res" }, ({ payload }) => {
        if (!payload?.update || payload.sender === this.awareness.clientID) return;
        if (payload.target && payload.target !== this.awareness.clientID) return;
        try {
          Y.applyUpdate(this.document, base64ToUint8(payload.update), REMOTE_ORIGIN);
        } catch {
          // ignore malformed sync responses
        }
      })
      .on("broadcast", { event: "awareness" }, ({ payload }) => {
        if (!payload?.update || payload.sender === this.awareness.clientID) return;
        try {
          if (typeof payload.sender === "number") {
            this.peerClientIds.add(payload.sender);
          }
          applyAwarenessUpdate(this.awareness, base64ToUint8(payload.update), REMOTE_ORIGIN);
        } catch {
          // ignore malformed awareness updates
        }
      })
      .on("broadcast", { event: "peer-leave" }, ({ payload }) => {
        if (typeof payload?.sender === "number" && payload.sender !== this.awareness.clientID) {
          this.peerClientIds.delete(payload.sender);
          removeAwarenessStates(this.awareness, [payload.sender], REMOTE_ORIGIN);
        }
      })
      .subscribe((status) => {
        if (this.destroyed) return;
        if (status === "SUBSCRIBED") {
          this.setStatus("connected");
          this.emit("connect");
          this.isSynced = true;
          this.emit("synced", { state: true });

          const sv = Y.encodeStateVector(this.document);
          this.sendBroadcast("yjs-sync-req", {
            sender: this.awareness.clientID,
            stateVector: uint8ToBase64(sv),
          });
          this.broadcastFullAwareness();
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
          this.isSynced = false;
          this.setStatus("disconnected");
          this.emit("disconnect");
        }
      });
  }

  setStatus(nextStatus) {
    this.status = nextStatus;
    this.emit("status", { status: nextStatus });
  }

  sendBroadcast(event, payload) {
    if (!this.channel || this.status !== "connected" || this.destroyed) return;
    try {
      this.channel.send({
        type: "broadcast",
        event,
        payload,
      });
    } catch {
      // ignore transient send errors
    }
  }

  broadcastFullAwareness() {
    const clients = Array.from(this.awareness.getStates().keys());
    if (!clients.length) return;
    const update = encodeAwarenessUpdate(this.awareness, clients);
    this.sendBroadcast("awareness", {
      sender: this.awareness.clientID,
      update: uint8ToBase64(update),
    });
  }

  handleDocUpdate(update, origin) {
    if (origin === REMOTE_ORIGIN || origin === DB_LOAD_ORIGIN || this.destroyed) {
      return;
    }

    this.sendBroadcast("yjs-update", {
      sender: this.awareness.clientID,
      update: uint8ToBase64(update),
    });

    if (this.canPersist()) {
      this.dirty = true;
      if (this.persistTimer) clearTimeout(this.persistTimer);
      this.persistTimer = setTimeout(() => {
        this.flushPersist();
      }, PERSIST_DEBOUNCE_MS);
    }
  }

  handleAwarenessUpdate({ added, updated, removed }, origin) {
    if (origin === REMOTE_ORIGIN || this.destroyed) return;
    const changed = added.concat(updated).concat(removed);
    if (!changed.length) return;
    const update = encodeAwarenessUpdate(this.awareness, changed);
    this.sendBroadcast("awareness", {
      sender: this.awareness.clientID,
      update: uint8ToBase64(update),
    });
  }

  async flushPersist() {
    if (this.persistTimer) {
      clearTimeout(this.persistTimer);
      this.persistTimer = null;
    }
    if (!this.dirty || !this.canPersist() || !this.supabase?.from) return;
    this.dirty = false;

    try {
      const stateUpdate = Y.encodeStateAsUpdate(this.document);
      const base64 = uint8ToBase64(stateUpdate);
      await this.supabase
        .from("documents")
        .update({ content: base64 })
        .eq("id", this.name);
    } catch {
      // ignore transient DB save errors; manual save and next edit still retry
    }
  }

  handleBeforeUnload() {
    this.sendBroadcast("peer-leave", { sender: this.awareness.clientID });
    if (this.dirty) {
      this.flushPersist();
    }
  }

  disconnect() {
    this.sendBroadcast("peer-leave", { sender: this.awareness.clientID });
    if (this.channel && this.supabase?.removeChannel) {
      this.supabase.removeChannel(this.channel);
      this.channel = null;
    }
    if (this.status !== "disconnected") {
      this.setStatus("disconnected");
      this.emit("disconnect");
    }
  }

  destroy() {
    if (this.destroyed) return;
    this.flushPersist();
    this.destroyed = true;
    if (this.persistTimer) {
      clearTimeout(this.persistTimer);
      this.persistTimer = null;
    }
    this.document.off("update", this.handleDocUpdate);
    this.awareness.off("update", this.handleAwarenessUpdate);
    if (typeof window !== "undefined") {
      window.removeEventListener("beforeunload", this.handleBeforeUnload);
    }
    this.disconnect();
    this.awareness.destroy();
    this.listeners.clear();
  }
}

export { DB_LOAD_ORIGIN, REMOTE_ORIGIN };
