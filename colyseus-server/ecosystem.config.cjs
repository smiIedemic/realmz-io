module.exports = {
  apps: [{
    name: "realmz-colyseus",
    script: "./build/index.js",
    time: true,
    watch: false,
    instances: 1,
    exec_mode: "fork",
    max_memory_restart: "512M",
    env: {
      NODE_ENV: "production",
    },
  }],
};
