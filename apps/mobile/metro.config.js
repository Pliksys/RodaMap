// Configuración de Metro: la de Expo más dos tipos de recurso de la escena 3D
// (la página HTML con el motor y el cielo HDR).
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
config.resolver.assetExts.push('html', 'hdr');

module.exports = config;
