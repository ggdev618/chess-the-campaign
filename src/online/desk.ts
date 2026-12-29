// Answers whoever calls, and leads them to their room. The same on a server and inside the browser of whoever hosts a game.
import { Ask, type Answer } from './messages.ts';
import { Room } from './room.ts';

/** Somebody at the other end of a connection. */
export interface Caller { send(text: string): void; close(): void }
export interface Heard { hear(text: string): void; gone(): void }

/** A browser gives up on a connection that is silent for longer than this, and so does the desk. See src/online/line.ts. */
const BEAT = 10_000;
/** No message is longer. */
const LONGEST = 2_000;

export interface DeskOptions {
  /** So that nobody can fill the memory with rooms. */
  most: number;
  newCode: () => string;
  /** Called after anything changes in a room. */
  changed?: (room: Room) => void;
}

export class Desk {
  private readonly rooms = new Map<string, Room>();
  private readonly callers = new Set<Caller>();
  private readonly options: DeskOptions;
  private readonly ticking: ReturnType<typeof setInterval>;

  constructor(options: DeskOptions) {
    this.options = options;
    this.ticking = setInterval(() => {
      for (const [code, room] of this.rooms) {
        room.tick();
        if (room.over) this.rooms.delete(code);
      }
    }, 200);
  }

  add(room: Room): void {
    this.rooms.set(room.code, room);
    room.onChange = () => this.options.changed?.(room);
  }
  private find(code: string): Room | undefined { const room = this.rooms.get(code); return room?.over ? undefined : room; }

  /** Somebody has called. Only those who may can open a room of their own. */
  answer(caller: Caller, mayCreate = true): Heard {
    let room: Room | undefined;
    let key = '';
    let alive = true;
    let over = false;
    const send = (answer: Answer) => { if (!over) caller.send(JSON.stringify(answer)); };
    const gone = () => {
      if (over) return;
      over = true;
      clearInterval(beat);
      this.callers.delete(caller);
      room?.lose(key, send);
    };
    const hangUp = () => { gone(); caller.close(); };
    const beat = setInterval(() => {
      if (!alive) return hangUp();
      alive = false;
      send({ type: 'beat' });
    }, BEAT);
    this.callers.add(caller);
    const enter = (into: Room, as: string, name: string) => {
      const reason = into.enter(as, name, send);
      if (reason) return send({ type: 'refused', reason });
      if (room && (room !== into || key !== as)) room.lose(key, send);
      room = into;
      key = as;
    };
    const hear = (text: string) => {
      if (over) return;
      alive = true;
      let ask: Ask;
      try {
        if (typeof text !== 'string' || text.length > LONGEST) throw new Error('too long');
        ask = Ask.parse(JSON.parse(text));
      } catch { return hangUp(); }
      switch (ask.type) {
        case 'beat': return;
        case 'create': {
          if (!mayCreate) return hangUp();
          // The answer may have been lost on the way, and then the same browser asks again.
          const { key: own } = ask;
          let made = [...this.rooms.values()].find((one) => !one.over && one.has(own));
          if (!made) {
            if (this.rooms.size >= this.options.most) return send({ type: 'refused', reason: 'busy' });
            made = new Room({ ...ask, code: this.options.newCode() });
            this.add(made);
          }
          return enter(made, own, ask.name);
        }
        case 'look': return send(this.find(ask.code)?.look(ask.key) ?? { type: 'refused', reason: 'gone' });
        case 'join': {
          const found = this.find(ask.code);
          return found ? enter(found, ask.key, ask.name) : send({ type: 'refused', reason: 'gone' });
        }
        case 'move': return room?.move(key, ask.ply, ask.uci);
        case 'gate': return room?.pass(key, ask);
        case 'seen': return room?.seen(key, ask.ply);
        default: return room?.[ask.type](key);
      }
    };
    return { hear, gone };
  }

  close(): void {
    clearInterval(this.ticking);
    for (const caller of [...this.callers]) caller.close();
  }
}
