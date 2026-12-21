import { copyFile, access } from 'node:fs/promises'
const root = 'dist/client/'
await copyFile(root + '_shell.html', root + 'index.html')
await access(root + 'newsis.png')
