module.exports = {
  apps: [{
    name: 'wasteland-chronicle',
    script: 'src/server.js',
    cwd: __dirname,
    env: { PORT: '4040', HOST: '127.0.0.1', SEED: '1', BOTS: '12', SPEED: '6' },
    autorestart: true,
    max_memory_restart: '400M',
  }],
};
