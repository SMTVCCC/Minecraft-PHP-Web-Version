// VoxelCraft entry point.
import { createGame } from './game.js';

const canvas = document.getElementById('game');
const ui = document.getElementById('ui');

createGame({ canvas, ui }).then((game) => game.start());
window.game = null; // will be set after load
