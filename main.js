process.env['NODE_TLS_REJECT_UNAUTHORIZED'] = '1'
import './config.js'
import { createRequire } from 'module'
import path, { join } from 'path'
import { fileURLToPath, pathToFileURL } from 'url'
import { platform } from 'process'
import * as ws from 'ws'
import fs, { readdirSync, statSync, unlinkSync, existsSync, mkdirSync, readFileSync, rmSync, watch } from 'fs'
import yargs from 'yargs'
import { spawn } from 'child_process'
import lodash from 'lodash'
import chalk from 'chalk'
import syntaxerror from 'syntax-error'
import { tmpdir } from 'os'
import { format } from 'util'
import P from 'pino'
import NodeCache from 'node-cache'
import qrcode from 'qrcode-terminal'
import readline from 'readline'
import { Low, JSONFile } from 'lowdb'
import { makeWASocket, protoType, serialize } from './lib/simple.js'
import store from './lib/store.js'
import { dbg, instrument } from './lib/debug.js'

const baileys = await import('@whiskeysockets/baileys')
const {
  DisconnectReason, useMultiFileAuthState, fetchLatestBaileysVersion,
  makeCacheableSignalKeyStore, jidNormalizedUser, Browsers
} = baileys
const { chain } = lodash
const PORT = process.env.PORT || process.env.SERVER_PORT || 3000

protoType()
serialize()

global.__filename = function filename(pathURL = import.meta.url, rmPrefix = platform !== 'win32') { return rmPrefix ? /file:\/\/\//.test(pathURL) ? fileURLToPath(pathURL) : pathURL : pathToFileURL(pathURL).toString() }
global.__dirname = function dirname(pathURL) { return path.dirname(global.__filename(pathURL, true)) }
global.__require = function require(dir = import.meta.url) { return createRequire(dir) }
global.API = (name, path = '/', query = {}, apikeyqueryname) => (name in global.APIs ? global.APIs[name] : name) + path + (query || apikeyqueryname ? '?' + new URLSearchParams(Object.entries({ ...query, ...(apikeyqueryname ? { [apikeyqueryname]: global.APIKeys[name in global.APIs ? global.APIs[name] : name] } : {}) })) : '')
global.timestamp = { start: new Date }

const __dirname = global.__dirname(import.meta.url)
global.opts = new Object(yargs(process.argv.slice(2)).exitProcess(false).parse())
global.prefix = new RegExp('^[' + (opts['prefix'] || '/i!#$%+£¢€¥^°=¶∆×÷π√✓©®:;?&.\\-.').replace(/[|\\{}()[\]^$+*?.\-\^]/g, '\\$&') + ']')

/* ---------- Base de datos ---------- */
let dbAdapter
if (/https?:\/\//.test(opts['db'] || '')) {
  const { default: CloudDBAdapter } = await import('./lib/cloudDBAdapter.js')
  dbAdapter = new CloudDBAdapter(opts['db'])
} else dbAdapter = new JSONFile(`${opts._[0] ? opts._[0] + '_' : ''}database.json`)
global.db = new Low(dbAdapter)
global.DATABASE = global.db
global.loadDatabase = async function loadDatabase() {
  if (global.db.READ) return new Promise((resolve) => { const t = setInterval(async () => { if (!global.db.READ) { clearInterval(t); resolve(global.db.data == null ? global.loadDatabase() : global.db.data) } }, 1000) })
  if (global.db.data !== null) return
  global.db.READ = true
  await global.db.read().catch(console.error)
  global.db.READ = null
  global.db.data = { users: {}, chats: {}, stats: {}, msgs: {}, sticker: {}, settings: {}, ...(global.db.data || {}) }
  global.db.chain = chain(global.db.data)
}
loadDatabase()

/* ---------- Sesión y conexión ---------- */
global.sessions = global.sessions || `${opts._[0] || 'sessions'}`
const { state, saveCreds } = await useMultiFileAuthState(global.sessions)
const msgRetryCounterCache = new NodeCache({ stdTTL: 0, checkperiod: 0 })
const userDevicesCache = new NodeCache({ stdTTL: 0, checkperiod: 0 })

let version
try { ({ version } = await fetchLatestBaileysVersion()) } catch (e) { console.log(chalk.yellow('No se pudo obtener la última versión de WhatsApp Web, se usa la de Baileys.')) }

const hasCreds = existsSync(join(global.sessions, 'creds.json'))
const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
const question = (t) => new Promise((r) => rl.question(t, r))
let usePairingCode = !!opts['code'] || !!global.botNumber
if (!hasCreds && !usePairingCode && !opts['qr']) {
  let opcion
  do {
    opcion = await question(chalk.bold.cyan('Seleccione una opción:\n') + chalk.cyan('1. Con código QR\n2. Con código de 8 dígitos\n--> '))
  } while (!/^[12]$/.test(opcion))
  usePairingCode = opcion === '2'
}

const connectionOptions = {
  logger: P({ level: 'silent' }),
  browser: Browsers.macOS('Safari'),
  auth: {
    creds: state.creds,
    keys: makeCacheableSignalKeyStore(state.keys, P({ level: 'fatal' }))
  },
  ...(version ? { version } : {}),
  markOnlineOnConnect: false,
  generateHighQualityLinkPreview: true,
  syncFullHistory: false,
  msgRetryCounterCache,
  userDevicesCache,
  defaultQueryTimeoutMs: undefined,
  keepAliveIntervalMs: 30000,
  getMessage: async (key) => {
    try {
      const jid = jidNormalizedUser(key.remoteJid)
      const msg = await store.loadMessage(jid, key.id)
      return msg?.message || undefined
    } catch { return undefined }
  },
  cachedGroupMetadata: async (jid) => global.conn?.chats?.[jid]?.metadata
}

global.conn = makeWASocket(connectionOptions)
conn.isInit = false

if (!hasCreds && usePairingCode && !conn.authState.creds.registered) {
  let num = (global.botNumber || '').replace(/\D/g, '')
  if (!num) num = (await question(chalk.bold.cyan('Ingrese el número del bot con código de país (ej. 573001234567):\n--> '))).replace(/\D/g, '')
  setTimeout(async () => {
    try {
      let code = await conn.requestPairingCode(num)
      code = code?.match(/.{1,4}/g)?.join('-') || code
      console.log(chalk.bold.magenta('CÓDIGO DE VINCULACIÓN:'), chalk.bold.green(code))
    } catch (e) { console.error('No se pudo pedir el código:', e) }
  }, 3000)
}

if (!opts['test']) {
  if (global.db) setInterval(async () => { if (global.db.data) await global.db.write().catch(console.error) }, 30 * 1000)
}
if (opts['server']) (await import('./server.js')).default(global.conn, PORT)

function clearTmp() {
  const tmp = [tmpdir(), join(__dirname, './tmp')].filter(existsSync)
  let n = 0
  for (const dirname of tmp) {
    for (const file of readdirSync(dirname)) {
      const p = join(dirname, file)
      try { const s = statSync(p); if (s.isFile() && Date.now() - s.mtimeMs >= 3 * 60 * 1000) { unlinkSync(p); n++ } } catch {}
    }
  }
  return n
}

/* ---------- Eventos de conexión ---------- */
let reconnecting = false
let retries = 0
async function connectionUpdate(update) {
  const { connection, lastDisconnect, isNewLogin, qr } = update
  if (isNewLogin) conn.isInit = true
  if (qr && !usePairingCode) {
    console.log(chalk.bold.cyan('Escanea este código QR desde WhatsApp > Dispositivos vinculados:'))
    qrcode.generate(qr, { small: true })
  }
  if (global.db.data == null) loadDatabase()
  if (connection === 'open') {
    reconnecting = false
    retries = 0
    if (conn.user?.id) conn.user.jid = conn.decodeJid(conn.user.id)
    dbg('conectado como', JSON.stringify({ id: conn.user?.id, lid: conn.user?.lid, jid: conn.user?.jid, name: conn.user?.name }))
    console.log(chalk.greenBright('╭───────────────────────────◉\n│\n│🌺◌*̥₊ Conectado correctamente.\n│\n╰───────────────────────────◉'))
  }
  if (connection === 'close') {
    const code = lastDisconnect?.error?.output?.statusCode ?? lastDisconnect?.error?.output?.payload?.statusCode
    console.log(chalk.red(`Conexión cerrada (código ${code ?? 'desconocido'}).`))
    if (code === DisconnectReason.loggedOut || code === 401) {
      console.log(chalk.red(`Sesión cerrada desde el teléfono. Borra la carpeta "${global.sessions}" y vuelve a vincular.`))
      return
    }
    if (reconnecting) return
    reconnecting = true
    const wait = code === DisconnectReason.restartRequired ? 500 : Math.min(3000 * 2 ** retries, 60000)
    retries++
    console.log(chalk.yellow(`Reconectando en ${Math.round(wait / 1000)}s (intento ${retries})...`))
    setTimeout(async () => {
      await global.reloadHandler(true).catch(console.error)
      global.timestamp.connect = new Date
      reconnecting = false
    }, wait)
  }
}

process.on('uncaughtException', console.error)
process.on('unhandledRejection', (r) => console.error('Rechazo no manejado:', r))

let isInit = true
let handler = await import('./handler.js')
global.reloadHandler = async function (restatConn) {
  try {
    const Handler = await import(`./handler.js?update=${Date.now()}`).catch(console.error)
    if (Object.keys(Handler || {}).length) handler = Handler
  } catch (e) { console.error(e) }
  if (restatConn) {
    const oldChats = global.conn.chats
    try { global.conn.ws.close() } catch {}
    conn.ev.removeAllListeners()
    global.conn = makeWASocket(connectionOptions, { chats: oldChats })
    isInit = true
  }
  if (!isInit) {
    conn.ev.off('messages.upsert', conn.handler)
    conn.ev.off('group-participants.update', conn.participantsUpdate)
    conn.ev.off('groups.update', conn.groupsUpdate)
    conn.ev.off('message.delete', conn.onDelete)
    conn.ev.off('connection.update', conn.connectionUpdate)
    conn.ev.off('creds.update', conn.credsUpdate)
  }

  conn.welcome = '*• Holaa :D Bienvenido/a al grupo!!*\n*━━━━━━━━━━━━━━━━*\n\n🌺 *• Nombre:* @user\n🌿 *• Bio:* @bio\n🕒 *• Hora:* @time\n🗓️ *• Fecha:* @date\n\n- *recuerda leer las reglas del grupo* -'
  conn.bye = '*👋 Hasta pronto, no te extrañaremos XD!!*\n*━━━━━━━━━━━━━━━━*\n\n🐢 *• Nombre:* @user\n🎋 *• Bio:* @bio\n🕒 *• Hora:* @time\n🗓️ *• Fecha:* @date\n\n- *Salúdame a Maradona bro* -'
  conn.spromote = '*⎡ •⚠️ Nuevo Admin detectado ⚠️• ⎦*\n*━━━━━━━━━━━━━━━━*\n🐢 *• Nombre:* @user\n🕒 *• Hora:* @time\n🗓️ *• Fecha:* @date\n*━━━━━━━━━━━━━━━━*'
  conn.sdemote = '❏ 🍃 *_@user ha dejado de ser administrador._*'
  conn.sDesc = '❏ 🍃 *_Se ha modificado la descripción del grupo._*\n\n*Nueva Descripción:* @desc'
  conn.sSubject = '❏ 🍃 *_Se ha modificado el nombre del grupo._*\n*Nuevo Nombre:* @subject'
  conn.sIcon = '❏ 🍃 *_Se ha cambiado la foto del grupo._*'
  conn.sRevoke = '❏ 🍃 *_Se ha actualizado el link del grupo._*\n*Link Nuevo:* @revoke'

  instrument(global.conn)
  conn.handler = handler.handler.bind(global.conn)
  conn.participantsUpdate = handler.participantsUpdate.bind(global.conn)
  conn.groupsUpdate = handler.groupsUpdate.bind(global.conn)
  conn.onDelete = handler.deleteUpdate.bind(global.conn)
  conn.connectionUpdate = connectionUpdate.bind(global.conn)
  conn.credsUpdate = saveCreds.bind(global.conn)
  conn.ev.on('messages.upsert', conn.handler)
  conn.ev.on('group-participants.update', conn.participantsUpdate)
  conn.ev.on('groups.update', conn.groupsUpdate)
  conn.ev.on('message.delete', conn.onDelete)
  conn.ev.on('connection.update', conn.connectionUpdate)
  conn.ev.on('creds.update', conn.credsUpdate)
  isInit = false
  return true
}

/* ---------- Plugins ---------- */
const pluginFolder = global.__dirname(join(__dirname, './plugins/index'))
const pluginFilter = (filename) => /\.js$/.test(filename)
global.plugins = {}
async function filesInit() {
  for (const filename of readdirSync(pluginFolder).filter(pluginFilter)) {
    try {
      const file = global.__filename(join(pluginFolder, filename))
      const module = await import(file)
      global.plugins[filename] = module.default || module
    } catch (e) {
      conn.logger.error(`Plugin '${filename}': ${e?.message || e}`)
      delete global.plugins[filename]
    }
  }
}
await filesInit().then(() => console.log(chalk.cyan(`Plugins cargados: ${Object.keys(global.plugins).length}`))).catch(console.error)

global.reload = async (_ev, filename) => {
  if (!pluginFilter(filename)) return
  const dir = global.__filename(join(pluginFolder, filename), true)
  if (filename in global.plugins) {
    if (existsSync(dir)) conn.logger.info(` ⤿ Plugin Actualizado • '${filename}'`)
    else { conn.logger.warn(` ⤿ Plugin Eliminado • '${filename}'`); return delete global.plugins[filename] }
  } else conn.logger.info(` ⤿ Nuevo Plugin • '${filename}'`)
  const err = syntaxerror(readFileSync(dir), filename, { sourceType: 'module', allowAwaitOutsideFunction: true })
  if (err) conn.logger.error(` ⤿ Error al cargar • '${filename}'\n${format(err)}`)
  else try {
    const module = await import(`${global.__filename(dir)}?update=${Date.now()}`)
    global.plugins[filename] = module.default || module
  } catch (e) {
    conn.logger.error(` ⤿ Error, Plugin requiere '${filename}\n${format(e)}'`)
  } finally {
    global.plugins = Object.fromEntries(Object.entries(global.plugins).sort(([a], [b]) => a.localeCompare(b)))
  }
}
Object.freeze(global.reload)
watch(pluginFolder, global.reload)
await global.reloadHandler()

async function _quickTest() {
  const test = await Promise.all([
    spawn('ffmpeg'), spawn('ffprobe'),
    spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-filter_complex', 'color', '-frames:v', '1', '-f', 'webp', '-']),
    spawn('convert'), spawn('magick'), spawn('gm'), spawn('find', ['--version'])
  ].map(p => Promise.race([
    new Promise(resolve => p.on('close', code => resolve(code !== 127))),
    new Promise(resolve => p.on('error', _ => resolve(false)))
  ])))
  const [ffmpeg, ffprobe, ffmpegWebp, convert, magick, gm, find] = test
  global.support = Object.freeze({ ffmpeg, ffprobe, ffmpegWebp, convert, magick, gm, find })
  if (!ffmpeg) console.log(chalk.yellow('⚠ ffmpeg no está instalado: stickers y audios no funcionarán.'))
}
setInterval(() => { try { const n = clearTmp(); if (n) console.log(chalk.cyanBright(`[AUTO-CLEARTMP] ${n} archivos eliminados`)) } catch (e) { console.error(e) } }, 180000)
_quickTest().then(() => conn.logger.info('Cargando...\n')).catch(console.error)
