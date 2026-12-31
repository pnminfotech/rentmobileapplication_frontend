const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);

// Keep Metro's worker pools small enough for Windows to avoid EMFILE errors.
config.maxWorkers = 2;

module.exports = config;
