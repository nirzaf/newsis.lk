import { copyFile, access, writeFile } from 'node:fs/promises'
const root = 'dist/client/'
await copyFile(root + '_shell.html', root + 'index.html')
await access(root + 'newsis.png')
await writeFile(root + 'newsis-workspace.txt', process.env.VITE_FIELD_ENV === 'production' ? 'production' : 'training')
