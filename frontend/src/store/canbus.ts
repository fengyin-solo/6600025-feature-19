import { defineStore } from 'pinia';
import { ref, computed } from 'vue';
import type { CanFrame, DbcMessage, BusStats, LoadHistoryPoint, LoadSpike } from '../types';
import { parseDbc, decodeCanFrame, DEFAULT_DBC_CONTENT } from '../utils/dbc-parser';

let frameIdCounter = 0;

export const useCanBusStore = defineStore('canbus', () => {
  const frames = ref<CanFrame[]>([]);
  const signals = ref<Map<string, { name: string; data: { time: number; value: number }[] }>>(new Map());
  const dbcMessages = ref<Map<number, DbcMessage>>(new Map());
  const filterId = ref('');
  const filterText = ref('');
  const isCapturing = ref(false);
  const pollInterval = ref<number | null>(null);

  const busStats = ref<BusStats>({
    totalFrames: 0,
    rxCount: 0,
    txCount: 0,
    errorCount: 0,
    busLoad: 0,
    lastUpdate: Date.now()
  });

  const loadHistory = ref<LoadHistoryPoint[]>([]);
  const loadSpikes = ref<LoadSpike[]>([]);
  const selectedSpikeId = ref<string | null>(null);
  const spikeTimeFilter = ref<{ start: number; end: number } | null>(null);

  const LOAD_HISTORY_WINDOW = 60000;
  const LOAD_SAMPLE_INTERVAL = 500;
  const SPIKE_THRESHOLD_WARNING = 60;
  const SPIKE_THRESHOLD_CRITICAL = 80;
  const SPIKE_MIN_DURATION = 1000;
  const MIN_LOAD_BASELINE = 20;

  let lastSampleTime = 0;
  let sampleFrameCount = 0;
  let spikeIdCounter = 0;
  let currentSpike: LoadSpike | null = null;

  const filteredFrames = computed(() => {
    let result = frames.value;

    if (spikeTimeFilter.value) {
      result = result.filter(f =>
        f.timestamp >= spikeTimeFilter.value!.start &&
        f.timestamp <= spikeTimeFilter.value!.end
      );
    }

    if (filterId.value.trim()) {
      const idFilter = filterId.value.trim().toLowerCase().replace(/^0x/, '');
      result = result.filter(f =>
        f.arbitrationId.toString(16).toLowerCase().includes(idFilter)
      );
    }

    if (filterText.value.trim()) {
      const textFilter = filterText.value.trim().toLowerCase();
      result = result.filter(f => {
        if (f.arbitrationId.toString(16).toLowerCase().includes(textFilter)) return true;
        if (f.data.toLowerCase().includes(textFilter)) return true;
        for (const key of Object.keys(f.decoded)) {
          if (key.toLowerCase().includes(textFilter)) return true;
        }
        return false;
      });
    }

    return result;
  });

  const avgLoad = computed(() => {
    if (loadHistory.value.length === 0) return 0;
    const sum = loadHistory.value.reduce((acc, p) => acc + p.load, 0);
    return sum / loadHistory.value.length;
  });

  const maxLoad = computed(() => {
    if (loadHistory.value.length === 0) return 0;
    return Math.max(...loadHistory.value.map(p => p.load));
  });

  const busLoadPercent = computed(() => {
    return busStats.value.busLoad.toFixed(1);
  });

  function addFrame(frame: CanFrame) {
    frames.value.push(frame);
    if (frames.value.length > 500) {
      frames.value = frames.value.slice(-500);
    }

    busStats.value.totalFrames++;
    if (frame.direction === 'RX') busStats.value.rxCount++;
    else busStats.value.txCount++;
    busStats.value.lastUpdate = Date.now();

    sampleFrameCount++;

    const now = Date.now();
    if (now - lastSampleTime >= LOAD_SAMPLE_INTERVAL) {
      const simulatedLoad = generateRealisticLoad();
      busStats.value.busLoad = simulatedLoad;

      const historyPoint: LoadHistoryPoint = {
        time: now,
        load: simulatedLoad,
        frameCount: sampleFrameCount
      };
      loadHistory.value.push(historyPoint);

      const cutoffTime = now - LOAD_HISTORY_WINDOW;
      loadHistory.value = loadHistory.value.filter(p => p.time >= cutoffTime);

      detectLoadSpike(historyPoint);

      sampleFrameCount = 0;
      lastSampleTime = now;
    }

    const msgDef = dbcMessages.value.get(frame.arbitrationId);
    if (msgDef) {
      const decoded = decodeCanFrame(frame, msgDef);
      frame.decoded = decoded;
      for (const [name, value] of Object.entries(decoded)) {
        if (!signals.value.has(name)) {
          signals.value.set(name, { name, data: [] });
        }
        const sig = signals.value.get(name)!;
        sig.data.push({ time: frame.timestamp, value });
        if (sig.data.length > 100) {
          sig.data = sig.data.slice(-100);
        }
      }
    }
  }

  function generateRealisticLoad(): number {
    const baseLoad = 15 + Math.random() * 25;
    const spikeChance = Math.random();
    if (spikeChance < 0.08) {
      return 70 + Math.random() * 25;
    } else if (spikeChance < 0.15) {
      return 55 + Math.random() * 15;
    }
    return baseLoad;
  }

  function detectLoadSpike(point: LoadHistoryPoint) {
    const severity: 'warning' | 'critical' | null =
      point.load >= SPIKE_THRESHOLD_CRITICAL ? 'critical' :
      point.load >= SPIKE_THRESHOLD_WARNING ? 'warning' : null;

    if (severity && !currentSpike) {
      currentSpike = {
        id: `spike-${++spikeIdCounter}`,
        startTime: point.time,
        endTime: point.time,
        peakLoad: point.load,
        avgLoad: point.load,
        frameCount: point.frameCount,
        severity,
        topFrameIds: []
      };
    } else if (severity && currentSpike) {
      currentSpike.endTime = point.time;
      currentSpike.peakLoad = Math.max(currentSpike.peakLoad, point.load);
      currentSpike.frameCount += point.frameCount;
      const duration = currentSpike.endTime - currentSpike.startTime;
      const pointCount = Math.floor(duration / LOAD_SAMPLE_INTERVAL) + 1;
      currentSpike.avgLoad = loadHistory.value
        .filter(p => p.time >= currentSpike!.startTime && p.time <= currentSpike!.endTime)
        .reduce((acc, p) => acc + p.load, 0) / pointCount;
      if (severity === 'critical' && currentSpike.severity === 'warning') {
        currentSpike.severity = 'critical';
      }
    } else if (!severity && currentSpike) {
      const duration = currentSpike.endTime - currentSpike.startTime;
      if (duration >= SPIKE_MIN_DURATION) {
        const spikeFrames = frames.value.filter(f =>
          f.timestamp >= currentSpike!.startTime && f.timestamp <= currentSpike!.endTime
        );
        const frameIdCounts = new Map<string, number>();
        for (const f of spikeFrames) {
          const key = f.arbitrationId.toString(16);
          frameIdCounts.set(key, (frameIdCounts.get(key) || 0) + 1);
        }
        const topIds = Array.from(frameIdCounts.entries())
          .sort((a, b) => b[1] - a[1])
          .slice(0, 5)
          .map(([id]) => id);
        currentSpike.topFrameIds = topIds;

        loadSpikes.value.push(currentSpike);
        if (loadSpikes.value.length > 20) {
          loadSpikes.value = loadSpikes.value.slice(-20);
        }
      }
      currentSpike = null;
    }
  }

  function selectSpike(spikeId: string | null) {
    selectedSpikeId.value = spikeId;
    if (spikeId) {
      const spike = loadSpikes.value.find(s => s.id === spikeId);
      if (spike) {
        spikeTimeFilter.value = {
          start: spike.startTime,
          end: spike.endTime
        };
      }
    } else {
      spikeTimeFilter.value = null;
    }
  }

  function clearSpikeSelection() {
    selectedSpikeId.value = null;
    spikeTimeFilter.value = null;
  }

  function clearFrames() {
    frames.value = [];
    signals.value = new Map();
    busStats.value = {
      totalFrames: 0,
      rxCount: 0,
      txCount: 0,
      errorCount: 0,
      busLoad: 0,
      lastUpdate: Date.now()
    };
    loadHistory.value = [];
    loadSpikes.value = [];
    selectedSpikeId.value = null;
    spikeTimeFilter.value = null;
    currentSpike = null;
    lastSampleTime = 0;
    sampleFrameCount = 0;
    frameIdCounter = 0;
    spikeIdCounter = 0;
  }

  function loadMockDbc() {
    parseAndLoadDbc(DEFAULT_DBC_CONTENT);
  }

  function parseAndLoadDbc(text: string) {
    dbcMessages.value = parseDbc(text);
  }

  function generateMockFrame(): CanFrame {
    const messageIds = Array.from(dbcMessages.value.keys());
    const arbId = messageIds.length > 0
      ? messageIds[Math.floor(Math.random() * messageIds.length)]
      : 0x7DF;

    const msgDef = dbcMessages.value.get(arbId);

    // Generate realistic OBD-II values
    const rpm = Math.floor(800 + Math.random() * 5200);
    const speed = Math.floor(Math.random() * 120);
    const temp = Math.floor(70 + Math.random() * 35);
    const throttle = Math.floor(Math.random() * 100);
    const load = Math.floor(Math.random() * 100);

    // Encode values into bytes (simplified encoding for display)
    const rpmRaw = Math.round(rpm / 0.25);
    const rpmLow = rpmRaw & 0xFF;
    const rpmHigh = (rpmRaw >> 8) & 0xFF;
    const speedByte = speed & 0xFF;
    const tempByte = (temp + 40) & 0xFF;
    const throttleByte = Math.round(throttle / 0.392) & 0xFF;
    const loadByte = Math.round(load / 0.392) & 0xFF;

    const dataBytes = [rpmLow, rpmHigh, speedByte, tempByte, throttleByte, loadByte, 0x00, 0x00];
    const dataHex = dataBytes.map(b => b.toString(16).padStart(2, '0').toUpperCase()).join(' ');

    const frame: CanFrame = {
      id: `frame-${++frameIdCounter}`,
      timestamp: Date.now(),
      arbitrationId: arbId,
      dlc: 8,
      data: dataHex,
      decoded: {},
      direction: Math.random() > 0.3 ? 'RX' : 'TX'
    };

    if (msgDef) {
      frame.decoded = {
        EngineRPM: rpm,
        VehicleSpeed: speed,
        CoolantTemp: temp,
        ThrottlePosition: throttle,
        EngineLoad: load
      };
    }

    return frame;
  }

  function startCapture() {
    if (isCapturing.value) return;
    isCapturing.value = true;

    // Load mock DBC if not loaded
    if (dbcMessages.value.size === 0) {
      loadMockDbc();
    }

    pollInterval.value = window.setInterval(() => {
      const frame = generateMockFrame();
      addFrame(frame);
    }, 200);
  }

  function stopCapture() {
    isCapturing.value = false;
    if (pollInterval.value !== null) {
      clearInterval(pollInterval.value);
      pollInterval.value = null;
    }
  }

  function decodeFrame(frame: CanFrame): Record<string, number> {
    const msgDef = dbcMessages.value.get(frame.arbitrationId);
    if (!msgDef) return {};
    return decodeCanFrame(frame, msgDef);
  }

  function exportFrames(): string {
    const header = 'Timestamp,Direction,CAN_ID,DLC,Data,Decoded\n';
    const rows = frames.value.map(f => {
      const decodedStr = Object.entries(f.decoded)
        .map(([k, v]) => `${k}=${v}`)
        .join('; ');
      return `${f.timestamp},${f.direction},0x${f.arbitrationId.toString(16).toUpperCase()},${f.dlc},"${f.data}","${decodedStr}"`;
    }).join('\n');
    return header + rows;
  }

  return {
    frames,
    signals,
    dbcMessages,
    filterId,
    filterText,
    busStats,
    isCapturing,
    filteredFrames,
    busLoadPercent,
    loadHistory,
    loadSpikes,
    selectedSpikeId,
    spikeTimeFilter,
    avgLoad,
    maxLoad,
    addFrame,
    clearFrames,
    loadMockDbc,
    parseAndLoadDbc,
    startCapture,
    stopCapture,
    decodeFrame,
    exportFrames,
    selectSpike,
    clearSpikeSelection
  };
});
