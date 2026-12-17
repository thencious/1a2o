export type Counters = {
  model?: string;
  input?: number;
  output?: number;
  total?: number;
  cached?: number;
  reasoning?: number;
  cost?: number;
  failed?: boolean;
  incomplete?: boolean;
  done?: boolean;
};
export function readCounters(data: unknown, into?: Counters): Counters;
export function responseMeter(streaming: boolean): {
  counters: Counters;
  write(chunk: Uint8Array): void;
  end(): Counters;
};
export function meteredResponse(
  response: Response,
  finish: (counters: Counters) => void,
): Response;
