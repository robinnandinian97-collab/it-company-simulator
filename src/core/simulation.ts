import { gameStore } from '@/state/gameStore';
import { checkMissions } from '@/systems/missions/missions';
import { checkAchievements } from '@/systems/achievements';
import { checkSchedule } from '@/systems/schedule/schedule';
import { processEconomy } from '@/systems/economy/economy';
import { processTickets } from '@/systems/tickets/tickets';
import { processStaff } from '@/systems/staff/staff';
import { processWholesale } from '@/systems/wholesale/wholesale';
import { processAppointments } from '@/systems/reception/appointments';
import { processVisitors } from '@/systems/reception/visitors';
import { processDevices } from '@/systems/repair/devices';
import { processUnderground } from '@/systems/underground/underground';
import { processNight } from '@/systems/night/night';
import { processGearShop } from '@/systems/underground/gear';
import { processHomes } from '@/systems/residential/burglary';

/**
 * Simulationskette: Nach jeder Zustandsänderung werten die Systeme Zeit und Zustand aus (Tagesabrechnung, Fristen,
 * neue Anfragen, Personal, Lieferungen, Termine, Besucher, Geräte, Keller, Nachtsystem, Ziele, Erfolge). Jede Funktion hat einen
 * eigenen Wiedereintrittsschutz.
 *
 * Wird vom Browser-Spiel (Game.ts) und vom Spielkern (core/) gleichermaßen genutzt – so gibt es die Spielregeln nur
 * einmal. Rückgabe: Funktion zum Abmelden.
 */
export function runSimulationStep(): void {
  processEconomy();
  checkSchedule();
  processTickets();
  processStaff();
  processWholesale();
  processAppointments();
  processVisitors();
  processDevices();
  processUnderground();
  processNight();
  processGearShop();
  processHomes();
  checkMissions();
  checkAchievements();
}

export function startSimulation(): () => void {
  return gameStore.subscribe(() => runSimulationStep());
}
