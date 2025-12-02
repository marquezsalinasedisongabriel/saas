import { Router } from 'express'
import { startMassMail, mailSettings } from '../mail/mailer.js'
import { authMiddleware } from '../middlewares/auth.js'


const r = Router()
r.use(authMiddleware)


r.post('/mail/start', async (req,res)=>{
const { templateHTML, perEmailDelayMs=0, batchSize=50, batchPauseMs=0 } = req.body
try { await startMassMail({ templateHTML, perEmailDelayMs, batchSize, batchPauseMs }); res.json({ ok:true, started:true }) } catch(e){ res.status(400).json({ error: e.message }) }
})


r.get('/mail/settings', (req,res)=>{ try { res.json({ ok:true, settings: mailSettings.get() }) } catch { res.status(500).json({ error:'Error obteniendo configuración de mail.' }) } })


r.post('/mail/settings', (req,res)=>{
const { smtp_host, smtp_port, smtp_user, smtp_pass, from_email, secure } = req.body
if (!smtp_host||!smtp_port||!smtp_user||!smtp_pass||!from_email) return res.status(400).json({ error:'Faltan campos obligatorios.' })
try { mailSettings.update({ smtp_host, smtp_port, smtp_user, smtp_pass, from_email, secure }); res.json({ ok:true, message:'Configuración guardada.' }) } catch { res.status(500).json({ error:'Error guardando configuración.' }) }
})


r.post('/mail/abort', (req,res)=>{ mailSettings.abort(); res.json({ ok:true, message:'Abortado' }) })


export default r
