import { Bike, Dumbbell, Footprints, Waves } from 'lucide-react'
import { dec, int } from './format.js'

const clock = (minutes) => {
  const s = Math.round(minutes * 60)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

export const SPORTS = {
  running: {
    label: 'Laufen', Icon: Footprints, unit: 'km', factor: 1000, example: 'Morgenlauf',
    tempo: (w) => ['Tempo', `${clock(w.duration_min / (w.distance_m / 1000))} min/km`],
  },
  swimming: {
    label: 'Schwimmen', Icon: Waves, unit: 'm', factor: 1, example: 'Bahnen im Hallenbad',
    tempo: (w) => ['Tempo', `${clock(w.duration_min / (w.distance_m / 100))} min/100 m`],
  },
  gym: { label: 'Gym', Icon: Dumbbell, example: 'Oberkörper B' },
  cycling: {
    label: 'Radfahren', Icon: Bike, unit: 'km', factor: 1000, example: 'Feierabendrunde',
    tempo: (w) => ['Geschwindigkeit', `${dec(Math.round(w.distance_m / 1000 / (w.duration_min / 60) * 10) / 10)} km/h`],
  },
}

export const distance = ({ sport, distance_m }) =>
  sport === 'swimming' ? `${int(distance_m)} m` : `${dec(distance_m / 1000)} km`
