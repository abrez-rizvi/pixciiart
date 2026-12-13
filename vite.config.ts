import * as path from 'node:path';
import { defineConfig } from 'vite';
import { createProjectApiHandler } from './src/server/project-server';

export default defineConfig({
  server: {
    host: '127.0.0.1',
  },
  plugins: [
    {
      name: 'pixciirt-project-api',
      configureServer(server) {
        const projectPath = process.env.PIXCIIRT_PROJECT
          ? path.resolve(process.env.PIXCIIRT_PROJECT)
          : path.resolve(process.cwd(), 'project.json');
        const handler = createProjectApiHandler({
          projectPath,
          workspaceRoot: process.cwd(),
          autoWatch: true,
        });
        server.middlewares.use((req, res, next) => {
          if (req.url?.startsWith('/api/') && handler.handleRequest(req, res)) {
            return;
          }
          next();
        });
        server.httpServer?.once('close', () => {
          handler.destroy();
        });
      },
    },
  ],
  build: {
    target: 'es2022',
    sourcemap: true,
  },
});
