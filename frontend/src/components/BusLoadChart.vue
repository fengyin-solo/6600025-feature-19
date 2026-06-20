<script setup lang="ts">
import { computed, ref } from 'vue';
import VChart from 'vue-echarts';
import { use } from 'echarts/core';
import { CanvasRenderer } from 'echarts/renderers';
import { LineChart, BarChart } from 'echarts/charts';
import {
  GridComponent,
  TooltipComponent,
  LegendComponent,
  MarkAreaComponent,
  VisualMapComponent
} from 'echarts/components';
import { useCanBusStore } from '../store/canbus';
import type { LoadSpike } from '../types';

use([
  CanvasRenderer,
  LineChart,
  BarChart,
  GridComponent,
  TooltipComponent,
  LegendComponent,
  MarkAreaComponent,
  VisualMapComponent
]);

const store = useCanBusStore();
const chartRef = ref<InstanceType<typeof VChart> | null>(null);

const chartOption = computed(() => {
  const historyData = store.loadHistory.map(p => [p.time, p.load]);

  const markAreas = store.loadSpikes.map(spike => {
    const isSelected = store.selectedSpikeId === spike.id;
    return [
      {
        name: spike.id,
        xAxis: spike.startTime,
        itemStyle: {
          color: isSelected
            ? (spike.severity === 'critical' ? 'rgba(239, 68, 68, 0.5)' : 'rgba(234, 179, 8, 0.5)')
            : (spike.severity === 'critical'
                ? 'rgba(239, 68, 68, 0.2)'
                : 'rgba(234, 179, 8, 0.2)'),
          borderColor: isSelected
            ? (spike.severity === 'critical' ? '#ef4444' : '#eab308')
            : (spike.severity === 'critical'
                ? 'rgba(239, 68, 68, 0.5)'
                : 'rgba(234, 179, 8, 0.5)'),
          borderWidth: isSelected ? 2 : 1,
          borderType: isSelected ? 'solid' : 'dashed'
        },
        label: {
          show: true,
          position: 'top',
          formatter: spike.severity === 'critical' ? '严重' : '警告',
          color: spike.severity === 'critical' ? '#ef4444' : '#eab308',
          fontSize: isSelected ? 11 : 10,
          fontWeight: 'bold'
        }
      },
      {
        xAxis: spike.endTime
      }
    ];
  });

  const warningLine = {
    yAxis: 55,
    lineStyle: {
      color: '#eab308',
      type: 'dashed' as const,
      width: 1
    },
    label: {
      show: true,
      position: 'end' as const,
      formatter: '警告阈值 (55%)',
      color: '#eab308',
      fontSize: 9
    }
  };

  const criticalLine = {
    yAxis: 75,
    lineStyle: {
      color: '#ef4444',
      type: 'dashed' as const,
      width: 1
    },
    label: {
      show: true,
      position: 'end' as const,
      formatter: '严重阈值 (75%)',
      color: '#ef4444',
      fontSize: 9
    }
  };

  return {
    backgroundColor: '#111827',
    tooltip: {
      trigger: 'axis' as const,
      backgroundColor: '#1f2937',
      borderColor: '#374151',
      textStyle: { color: '#e5e7eb', fontSize: 12 },
      axisPointer: {
        type: 'cross' as const,
        label: {
          backgroundColor: '#374151',
          color: '#e5e7eb',
          fontSize: 10
        }
      },
      formatter: (params: any) => {
        if (!Array.isArray(params) || params.length === 0) return '';
        const time = new Date(params[0].value[0]).toLocaleTimeString('zh-CN', { hour12: false });
        let html = `<div style="font-size:11px;color:#9ca3af">${time}</div>`;
        for (const p of params) {
          html += `<div style="display:flex;align-items:center;gap:6px;margin-top:4px">
            <span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${p.color}"></span>
            <span>${p.seriesName}: <b>${Number(p.value[1]).toFixed(1)}%</b></span>
          </div>`;
        }
        return html;
      }
    },
    legend: {
      top: 8,
      right: 10,
      textStyle: { color: '#9ca3af', fontSize: 11 },
      itemWidth: 12,
      itemHeight: 2
    },
    grid: {
      left: 55,
      right: 20,
      top: 40,
      bottom: 30
    },
    xAxis: {
      type: 'time' as const,
      axisLabel: {
        color: '#6b7280',
        fontSize: 10,
        formatter: (val: number) => {
          const d = new Date(val);
          return d.toLocaleTimeString('zh-CN', { hour12: false });
        }
      },
      axisLine: { lineStyle: { color: '#374151' } },
      splitLine: { lineStyle: { color: '#1f2937' } }
    },
    yAxis: {
      type: 'value' as const,
      min: 0,
      max: 100,
      axisLabel: {
        color: '#6b7280',
        fontSize: 10,
        formatter: '{value}%'
      },
      axisLine: { lineStyle: { color: '#374151' } },
      splitLine: { lineStyle: { color: '#1f2937' } }
    },
    series: [
      {
        name: '总线负载',
        type: 'line' as const,
        smooth: true,
        symbol: 'none',
        lineStyle: { width: 2, color: '#06b6d4' },
        areaStyle: {
          color: {
            type: 'linear' as const,
            x: 0, y: 0, x2: 0, y2: 1,
            colorStops: [
              { offset: 0, color: 'rgba(6, 182, 212, 0.35)' },
              { offset: 1, color: 'rgba(6, 182, 212, 0.02)' }
            ]
          }
        },
        data: historyData,
        markLine: {
          silent: true,
          symbol: 'none',
          data: [warningLine, criticalLine]
        },
        markArea: {
          silent: false,
          data: markAreas
        }
      }
    ]
  };
});

function formatTime(ts: number): string {
  const d = new Date(ts);
  return d.toLocaleTimeString('zh-CN', { hour12: false }) + '.' +
    d.getMilliseconds().toString().padStart(3, '0');
}

function formatDuration(start: number, end: number): string {
  const ms = end - start;
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

function getSeverityColor(severity: LoadSpike['severity']): string {
  return severity === 'critical' ? 'text-red-400' : 'text-yellow-400';
}

function getSeverityBg(severity: LoadSpike['severity']): string {
  return severity === 'critical' ? 'bg-red-900/30 border-red-500/50' : 'bg-yellow-900/30 border-yellow-500/50';
}

function getSeverityLabel(severity: LoadSpike['severity']): string {
  return severity === 'critical' ? '严重' : '警告';
}

function handleSpikeClick(spike: LoadSpike) {
  if (store.selectedSpikeId === spike.id) {
    store.clearSpikeSelection();
  } else {
    store.selectSpike(spike.id);
  }
}

function handleChartClick(params: any) {
  if (params?.componentType === 'markArea') {
    const spikeId = params?.name || params?.data?.name;
    if (spikeId) {
      if (store.selectedSpikeId === spikeId) {
        store.clearSpikeSelection();
      } else {
        store.selectSpike(spikeId);
      }
    }
  }
}
</script>

<template>
  <div class="flex flex-col h-full bg-gray-900 rounded-lg overflow-hidden">
    <div class="px-4 py-2 bg-gray-800 border-b border-gray-700 flex items-center justify-between">
      <h3 class="text-sm font-semibold text-gray-300">总线负载监控</h3>
      <div class="flex items-center gap-3 text-xs">
        <span class="text-gray-500">
          平均: <span class="text-cyan-400 font-mono font-bold">{{ store.avgLoad.toFixed(1) }}%</span>
        </span>
        <span class="text-gray-500">
          峰值: <span class="text-orange-400 font-mono font-bold">{{ store.maxLoad.toFixed(1) }}%</span>
        </span>
      </div>
    </div>

    <div class="flex-1 flex flex-col overflow-hidden">
      <div class="h-2/5 p-2 border-b border-gray-800">
        <VChart
          ref="chartRef"
          :option="chartOption"
          autoresize
          class="w-full h-full cursor-pointer"
          style="min-height: 120px;"
          @click="handleChartClick"
        />
      </div>

      <div class="flex-1 flex flex-col overflow-hidden">
        <div class="px-4 py-2 bg-gray-800/50 flex items-center justify-between border-b border-gray-700">
          <h4 class="text-xs font-semibold text-gray-400">突增时段记录</h4>
          <span class="text-xs text-gray-500">{{ store.loadSpikes.length }} 条记录</span>
        </div>

        <div class="flex-1 overflow-auto p-2 space-y-2">
          <div
            v-for="spike in store.loadSpikes.slice().reverse()"
            :key="spike.id"
            @click="handleSpikeClick(spike)"
            class="p-2 rounded border cursor-pointer transition-all"
            :class="[
              getSeverityBg(spike.severity),
              store.selectedSpikeId === spike.id
                ? 'ring-2 ring-cyan-500 ring-offset-1 ring-offset-gray-900'
                : 'hover:bg-gray-800/50'
            ]"
          >
            <div class="flex items-center justify-between mb-1">
              <div class="flex items-center gap-2">
                <span
                  class="px-1.5 py-0.5 rounded text-xs font-bold"
                  :class="spike.severity === 'critical' ? 'bg-red-500/20 text-red-400' : 'bg-yellow-500/20 text-yellow-400'"
                >
                  {{ getSeverityLabel(spike.severity) }}
                </span>
                <span class="text-xs text-gray-400 font-mono">
                  {{ formatTime(spike.startTime) }}
                </span>
              </div>
              <span class="text-xs text-gray-500">
                {{ formatDuration(spike.startTime, spike.endTime) }}
              </span>
            </div>

            <div class="grid grid-cols-3 gap-2 text-xs">
              <div>
                <span class="text-gray-500">峰值</span>
                <div :class="getSeverityColor(spike.severity)" class="font-mono font-bold">
                  {{ spike.peakLoad.toFixed(1) }}%
                </div>
              </div>
              <div>
                <span class="text-gray-500">平均</span>
                <div class="text-cyan-400 font-mono font-bold">
                  {{ spike.avgLoad.toFixed(1) }}%
                </div>
              </div>
              <div>
                <span class="text-gray-500">帧数</span>
                <div class="text-gray-300 font-mono font-bold">
                  {{ spike.frameCount }}
                </div>
              </div>
            </div>

            <div v-if="spike.topFrameIds.length > 0" class="mt-2 pt-2 border-t border-gray-700">
              <span class="text-xs text-gray-500">高频帧ID:</span>
              <div class="flex flex-wrap gap-1 mt-1">
                <span
                  v-for="id in spike.topFrameIds"
                  :key="id"
                  class="px-1.5 py-0.5 bg-gray-800 rounded text-xs font-mono text-cyan-400"
                >
                  0x{{ id.toUpperCase() }}
                </span>
              </div>
            </div>
          </div>

          <div v-if="store.loadSpikes.length === 0" class="flex items-center justify-center h-full text-gray-600 text-sm">
            暂无突增记录
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
