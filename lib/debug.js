// Diagnóstico: se activa con --debug  (o variable de entorno NYAN_DEBUG=1)
import chalk from 'chalk'

export const debugOn = () => !!(global.opts?.['debug'] || process.env.NYAN_DEBUG)
export const dbg = (...a) => { if (debugOn()) console.log(chalk.gray('[debug]'), ...a) }

// Envuelve sendMessage / relayMessage para registrar si cada envío llega a WhatsApp
export function instrument(conn) {
  if (!debugOn() || conn.__instrumented) return
  conn.__instrumented = true
  for (const fn of ['sendMessage', 'relayMessage']) {
    const orig = conn[fn]?.bind(conn)
    if (!orig) continue
    conn[fn] = async (...args) => {
      const to = args[0]
      const what = fn === 'sendMessage' ? Object.keys(args[1] || {}).filter(k => !['contextInfo', 'quoted', 'mentions'].includes(k)).join(',') : Object.keys(args[1] || {}).join(',')
      const t0 = Date.now()
      dbg(`➜ ${fn} a ${to} [${what}]`)
      const slow = setTimeout(() => console.log(chalk.yellow(`[debug] ⏳ ${fn} a ${to} lleva 15 s sin completarse`)), 15000)
      try {
        const r = await orig(...args)
        console.log(chalk.green(`[debug] ✓ ${fn} enviado a ${to} (${Date.now() - t0} ms)`))
        return r
      } catch (e) {
        console.log(chalk.red(`[debug] ✗ ${fn} FALLÓ a ${to}: ${e?.message || e}`))
        throw e
      } finally { clearTimeout(slow) }
    }
  }
}
