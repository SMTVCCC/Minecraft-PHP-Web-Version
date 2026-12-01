/**
 * 物品图标生成：把 16x16 贴图合成为等距立方体 / 扁平图标。
 */
import { canvas2d } from '../core/util.js';

const cache = new Map();

function shadePolygon(ctx, points, alpha) {
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i++) ctx.lineTo(points[i][0], points[i][1]);
  ctx.closePath();
  ctx.fillStyle = `rgba(0,0,0,${alpha})`;
  ctx.fill();
  ctx.restore();
}

function drawFace(ctx, img, originX, originY, ax, ay, bx, by, shade) {
  ctx.save();
  ctx.setTransform(ax, ay, bx, by, originX, originY);
  ctx.imageSmoothingEnabled = false;
  if (img) ctx.drawImage(img, 0, 0, 16, 16);
  ctx.restore();
  if (shade > 0) {
    const points = [
      [originX, originY],
      [originX + ax * 16, originY + ay * 16],
      [originX + ax * 16 + bx * 16, originY + ay * 16 + by * 16],
      [originX + bx * 16, originY + by * 16],
    ];
    shadePolygon(ctx, points, shade);
  }
}

export function blockIcon(registry, atlas, blockName, size = 48) {
  const key = `b:${blockName}:${size}`;
  if (cache.has(key)) return cache.get(key);
  const block = registry.get(blockName);
  const canvas = canvas2d(size, size);
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  if (!block) return canvas.toDataURL();

  const topTile = atlas.getTileCanvas(block.tileNames[2]);
  const sideTile = atlas.getTileCanvas(block.tileNames[4]);

  if (block.renderType === 'cross') {
    const img = topTile || sideTile;
    ctx.shadowColor = 'rgba(0,0,0,0.45)';
    ctx.shadowBlur = size * 0.12;
    ctx.shadowOffsetY = size * 0.06;
    if (img) ctx.drawImage(img, size * 0.12, size * 0.06, size * 0.76, size * 0.76);
    ctx.shadowColor = 'transparent';
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    ctx.beginPath();
    ctx.ellipse(size * 0.5, size * 0.86, size * 0.26, size * 0.08, 0, 0, Math.PI * 2);
    ctx.fill();
    const url = canvas.toDataURL();
    cache.set(key, url);
    return url;
  }

  const s = size / 64;
  const cx = size / 2;
  // 立方体几何（64 单位基准）
  const topOrigin = [8 * s, 18 * s];
  const topX = [1.5 * s, -0.75 * s];
  const topY = [1.5 * s, 0.75 * s];
  const leftOrigin = [8 * s, 18 * s];
  const leftX = [1.5 * s, 0.75 * s];
  const leftY = [0, 1.625 * s];
  const rightOrigin = [56 * s, 18 * s];
  const rightX = [-1.5 * s, 0.75 * s];
  const rightY = [0, 1.625 * s];

  // 绘制三个面
  drawFace(ctx, sideTile, leftOrigin[0], leftOrigin[1], leftX[0], leftX[1], leftY[0], leftY[1], 0.28);
  drawFace(ctx, sideTile, rightOrigin[0], rightOrigin[1], rightX[0], rightX[1], rightY[0], rightY[1], 0.42);
  drawFace(ctx, topTile, topOrigin[0], topOrigin[1], topX[0], topX[1], topY[0], topY[1], 0.02);

  // 边框
  ctx.strokeStyle = 'rgba(0,0,0,0.35)';
  ctx.lineWidth = Math.max(1, s);
  ctx.beginPath();
  ctx.moveTo(8 * s, 18 * s);
  ctx.lineTo(32 * s, 6 * s);
  ctx.lineTo(56 * s, 18 * s);
  ctx.lineTo(56 * s, 44 * s);
  ctx.lineTo(32 * s, 56 * s);
  ctx.lineTo(8 * s, 44 * s);
  ctx.closePath();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(32 * s, 6 * s);
  ctx.lineTo(32 * s, 30 * s);
  ctx.lineTo(8 * s, 18 * s);
  ctx.moveTo(32 * s, 30 * s);
  ctx.lineTo(56 * s, 18 * s);
  ctx.stroke();

  const url = canvas.toDataURL();
  cache.set(key, url);
  return url;
}

export function itemIcon(registry, atlas, itemName, size = 48) {
  const key = `i:${itemName}:${size}`;
  if (cache.has(key)) return cache.get(key);
  const item = registry.item(itemName);
  const block = registry.get(itemName);
  if (block && block.name !== 'air') {
    const icon = blockIcon(registry, atlas, itemName, size);
    cache.set(key, icon);
    return icon;
  }
  const canvas = canvas2d(size, size);
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  const img = atlas.getTileCanvas(item ? item.icon : itemName);
  if (img) {
    ctx.shadowColor = 'rgba(0,0,0,0.4)';
    ctx.shadowBlur = size * 0.08;
    ctx.shadowOffsetY = size * 0.04;
    ctx.drawImage(img, size * 0.1, size * 0.1, size * 0.8, size * 0.8);
  }
  const url = canvas.toDataURL();
  cache.set(key, url);
  return url;
}

export function iconFor(registry, atlas, name, size = 48) {
  if (!name) return '';
  const block = registry.get(name);
  if (block && block.name !== 'air') return blockIcon(registry, atlas, name, size);
  return itemIcon(registry, atlas, name, size);
}

export function clearIconCache() {
  cache.clear();
}
