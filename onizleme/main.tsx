// Örnek veriyle çalışan tek sayfalık önizleme. Kayıtlar bellekte durur, sayfa yenilenince başa döner.
import 'fake-indexeddb/auto'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import '../src/design/index.css'
import { App } from '../src/app/App'
import { localToday } from '../src/app/data'
import { demoData } from '../src/db/demo'
import { replaceAll } from '../src/db/repo'

await replaceAll(demoData(localToday().slice(0, 7)), { demo: true })
createRoot(document.getElementById('root')!).render(<StrictMode><App router={MemoryRouter} /></StrictMode>)
