import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig({plugins:[react()],server:{host:'0.0.0.0',port:Number(process.env.PORT)||3000,proxy:{'/api':'http://localhost:3001','/uploads':'http://localhost:3001','/socket.io':'ws://localhost:3001'}}});
