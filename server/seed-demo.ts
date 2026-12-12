/**
 * Carga la empresa de ejemplo desde la consola (lo mismo que el botón de Ajustes).
 * Uso: npm run seed:demo            (solo si aún no hay datos de ejemplo)
 *      npm run seed:demo -- --force (repone el ejemplo desde cero)
 * Los datos reales nunca se tocan.
 */
import { demoStatus, loadDemo } from './demo.ts';

const current = demoStatus();
if (current.areas + current.people > 0 && !process.argv.includes('--force')) {
  console.log('Ya hay datos de ejemplo. Usa "npm run seed:demo -- --force" para reponerlos desde cero.');
} else {
  const r = loadDemo();
  console.log(`Datos de ejemplo cargados: ${r.areas} áreas y ${r.people} personas.`);
}
