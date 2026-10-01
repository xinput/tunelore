const cron = require('node-cron')
const { runReleaseSync, runEventsSync } = require('./sync')

const INTERVAL_TO_CRON = {
  6: '0 */6 * * *',
  12: '0 */12 * * *',
  24: '0 0 * * *',
  48: '0 0 */2 * *',
  72: '0 0 */3 * *',
  168: '0 0 * * 0',
}

let eventsTask = null

function startScheduler() {
  const schedule = process.env.CRON_SCHEDULE || '0 8 * * *'
  console.log(`[scheduler] Releases cron: ${schedule}`)
  cron.schedule(schedule, () => {
    runReleaseSync().catch(err => console.error('[scheduler] Release sync error:', err.message))
  })
}

function scheduleEventsCron(intervalHours) {
  if (eventsTask) eventsTask.stop()
  const expr = INTERVAL_TO_CRON[Number(intervalHours)] || '0 0 * * *'
  console.log(`[scheduler] Events cron: ${expr} (every ${intervalHours}h)`)
  eventsTask = cron.schedule(expr, () => {
    runEventsSync().catch(err => console.error('[scheduler] Events sync error:', err.message))
  })
}

module.exports = { startScheduler, scheduleEventsCron }
