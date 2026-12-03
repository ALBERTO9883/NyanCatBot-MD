// Descarga de YouTube con varias APIs de respaldo (se prueban en orden hasta que una responda).
// Puedes sobrescribir los hosts en config.js con global.ytApis = { faa: '...', delirius: '...' }
import axios from 'axios'

const hosts = () => ({
  faa: 'https://api-faa.my.id',
  delirius: 'https://api.delirius.online',
  ...(global.ytApis || {})
})

const get = (url) => axios.get(url, { timeout: 25000, headers: { 'User-Agent': 'Mozilla/5.0' } }).then(r => r.data)

const providers = {
  audio: [
    async (link) => {
      const j = await get(`${hosts().faa}/faa/ytmp3?url=${encodeURIComponent(link)}`)
      const r = j?.result
      return r?.mp3 && { title: r.title, thumbnail: r.thumbnail, url: r.mp3 }
    },
    async (link) => {
      const j = await get(`${hosts().delirius}/download/ytmp3?url=${encodeURIComponent(link)}`)
      return j?.data?.download && { title: j.data.title, thumbnail: j.data.image || j.data.thumbnail, url: j.data.download }
    }
  ],
  video: [
    async (link) => {
      const j = await get(`${hosts().faa}/faa/ytmp4?url=${encodeURIComponent(link)}`)
      const r = j?.result
      return r?.download_url && { title: r.title, thumbnail: r.thumbnail, url: r.download_url }
    },
    async (link) => {
      const j = await get(`${hosts().delirius}/download/ytmp4?url=${encodeURIComponent(link)}&format=360p`)
      return j?.data?.download && { title: j.data.title, thumbnail: j.data.image || j.data.thumbnail, url: j.data.download }
    }
  ]
}

export async function ytDownload(link, type = 'audio') {
  let lastError
  for (const provider of providers[type]) {
    try {
      const res = await provider(link)
      if (res?.url) return res
    } catch (e) { lastError = e }
  }
  throw new Error(`Ninguna API de descarga respondió${lastError ? ': ' + lastError.message : ''}`)
}
