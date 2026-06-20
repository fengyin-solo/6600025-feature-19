export interface CanFrame {
  id: string;
  timestamp: number;
  arbitrationId: number;
  dlc: number;
  data: string;
  decoded: Record<string, number>;
  direction: 'RX' | 'TX';
}

export interface DbcSignal {
  name: string;
  startBit: number;
  bitLength: number;
  factor: number;
  offset: number;
  unit: string;
  minValue: number;
  maxValue: number;
  messageId: number;
}

export interface DbcMessage {
  id: number;
  name: string;
  dlc: number;
  sender: string;
  signals: DbcSignal[];
}

export interface BusStats {
  totalFrames: number;
  rxCount: number;
  txCount: number;
  errorCount: number;
  busLoad: number;
  lastUpdate: number;
}

export interface LoadHistoryPoint {
  time: number;
  load: number;
  frameCount: number;
}

export interface LoadSpike {
  id: string;
  startTime: number;
  endTime: number;
  peakLoad: number;
  avgLoad: number;
  frameCount: number;
  severity: 'warning' | 'critical';
  topFrameIds: string[];
}
