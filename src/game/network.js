import { joinRoom } from 'trystero/mqtt';
import { APP_ID } from './config.js';

export class RoomNet {
  constructor(handlers = {}) {
    this.handlers = handlers;
    this.room = null;
    this.code = null;
    this.solo = false;
    this.actions = {};
  }

  join(roomCode) {
    this.leave();
    this.solo = false;
    this.code = roomCode.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
    this.room = joinRoom({ appId: APP_ID }, `room-${this.code}`);

    const keys = ['join', 'start', 'hit', 'state', 'respawn'];
    keys.forEach((k) => {
      const [send, recv] = this.room.makeAction(k);
      this.actions[k] = send;
      recv((payload, peerId) => this.handlers[k]?.(payload, peerId));
    });

    this.room.onPeerJoin((peerId) => this.handlers.peerJoin?.(peerId));
    this.room.onPeerLeave((peerId) => this.handlers.peerLeave?.(peerId));
    return this.code;
  }

  enterSolo() {
    this.leave();
    this.solo = true;
    this.code = 'SOLO';
  }

  send(key, payload) {
    if (this.solo || !this.actions[key]) return;
    this.actions[key](payload);
  }

  leave() {
    if (this.room) {
      this.room.leave();
      this.room = null;
    }
    this.actions = {};
    this.code = null;
  }
}
