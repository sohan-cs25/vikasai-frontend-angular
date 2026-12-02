import { Injectable } from '@angular/core';

/**
 * A one-time message for the next weather page, such as "Alert sent for sending." after a
 * staff alert opens its alert page (FE-WTH-14). In memory; read once.
 */
@Injectable({ providedIn: 'root' })
export class WeatherFlash {
  #message: string | null = null;

  set(message: string): void {
    this.#message = message;
  }

  take(): string | null {
    const message = this.#message;
    this.#message = null;
    return message;
  }
}
