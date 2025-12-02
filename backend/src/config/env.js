import 'dotenv/config'


export const env = {
META_TOKEN: process.env.META_TOKEN || '',
PHONE_NUMBER_ID: process.env.PHONE_NUMBER_ID || '',
API_VERSION: process.env.API_VERSION || 'v20.0',
VERIFY_TOKEN: process.env.VERIFY_TOKEN || 'mi-token-dev',
JWT_SECRET: process.env.JWT_SECRET || 'super-secreto-largo',
PORT: Number(process.env.PORT || 3001),
ADMIN_EMAIL: (process.env.ADMIN_EMAIL || 'admin@demo.com').toLowerCase(),
ADMIN_PASSWORD: process.env.ADMIN_PASSWORD || 'admin123'
}


export const WURL = `https://graph.facebook.com/${env.API_VERSION}/${env.PHONE_NUMBER_ID}/messages`