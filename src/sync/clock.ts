// When a change was made, as a string that sorts in the order changes happened: the time, a counter
// for changes within one millisecond, and the device, so two devices never make the same stamp. The
// clock never runs behind a stamp it has seen, so an edit made after reading another device's edit
// always counts as the later one, even when one device's clock is slow.

const TIME = 9 // base-36 digits, good until the year 5188
const COUNT = 4

export class Clock {
  private time = 0
  private count = 0

  constructor(readonly device: string, private readonly now: () => number = Date.now) {}

  tick(): string {
    const now = this.now()
    if (now > this.time) { this.time = now; this.count = 0 } else this.count += 1
    return stampOf(this.time, this.count, this.device)
  }

  seen(stamp: string) {
    const time = parseInt(stamp.slice(0, TIME), 36)
    const count = parseInt(stamp.slice(TIME, TIME + COUNT), 36)
    if (!Number.isFinite(time) || !Number.isFinite(count)) return
    if (time > this.time) { this.time = time; this.count = count } else if (time === this.time) this.count = Math.max(this.count, count)
  }
}

function stampOf(time: number, count: number, device: string) {
  return `${time.toString(36).padStart(TIME, '0')}${count.toString(36).padStart(COUNT, '0')}.${device}`
}

// For data that was there before syncing began: older than every real change, so anything another
// device has already changed wins over it.
export function originStamp(device: string) {
  return stampOf(0, 0, device)
}
