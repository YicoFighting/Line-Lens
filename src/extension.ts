import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';

const pdfjsWorker = require('pdfjs-dist/legacy/build/pdf.worker.js');
(globalThis as any).pdfjsWorker = pdfjsWorker;

let outputChannel: vscode.OutputChannel | undefined;

function log(msg: string): void {
  const line = '[CI] ' + msg;
  if (outputChannel) { outputChannel.appendLine(line); }
  console.log(line);
}

async function extractPdfText(buffer: Buffer): Promise<string> {
  const pdfjsLib = require('pdfjs-dist/legacy/build/pdf.js');
  const data = new Uint8Array(buffer);
  const doc = await pdfjsLib.getDocument({ data, useSystemFonts: true, isEvalSupported: false, disableFontFace: true }).promise;
  const texts: string[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const content = await page.getTextContent();
    texts.push(content.items.map((item: any) => item.str).join(''));
  }
  doc.destroy();
  return texts.join('\n\n');
}

interface TreeNode {
  name: string;
  path: string;
  type: 'file' | 'directory';
  children?: TreeNode[];
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function commandUri(command: string, args: unknown[]): string {
  return 'command:' + command + '?' + encodeURIComponent(JSON.stringify(args));
}

function renderStaticTree(nodes: TreeNode[], depth = 0): string {
  let html = '';
  for (const node of nodes) {
    if (node.type === 'directory') {
      const children = renderStaticTree(node.children ?? [], depth + 1);
      if (!children) continue;
      const indent = depth * 12;
      html += '<details class="tree-node">';
      html += '<summary class="tree-folder" style="padding-left:' + (8 + indent) + 'px" data-path="' + escapeHtml(node.path) + '">';
      html += '<span class="arrow"><svg width="10" height="10" viewBox="0 0 16 16" fill="currentColor"><path d="M5.72 3.47a.75.75 0 011.06 0l4.5 4.5a.75.75 0 010 1.06l-4.5 4.5a.75.75 0 01-1.06-1.06L9.69 8 5.72 4.53a.75.75 0 010-1.06z"/></svg></span>';
      html += '<span class="icon" style="color:var(--vscode-symbolIcon-folderForeground, #e2b353)"><svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M1.75 1A1.75 1.75 0 000 2.75v10.5C0 14.216.784 15 1.75 15h12.5A1.75 1.75 0 0016 13.25v-8.5A1.75 1.75 0 0014.25 3H7.58L6.08 1.5H1.75zM1.5 2.75c0-.138.112-.25.25-.25h4.08l1.5 1.5h6.92c.138 0 .25.112.25.25v1.25H1.5V2.75zm0 2.75h13v7.75c0 .138-.112.25-.25.25H1.75a.25.25 0 01-.25-.25V5.5z"/></svg></span>';
      html += '<span>' + escapeHtml(node.name) + '</span>';
      html += '</summary>';
      html += '<div class="tree-children">' + children + '</div>';
      html += '</details>';
    } else {
      const indent = depth * 12;
      const fileUri = commandUri('lineLens.readFile', [node.path]);
      html += '<div class="tree-node">';
      html += '<a class="tree-file" href="' + fileUri + '" style="padding-left:' + (8 + indent + 18) + 'px" data-file="' + escapeHtml(node.path) + '">';
      html += '<span class="icon" style="color:var(--vscode-symbolIcon-fileForeground, var(--vscode-foreground)); opacity:0.85"><svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M3.75 1.5a.25.25 0 00-.25.25v12.5c0 .138.112.25.25.25h9.5c.138 0 .25-.112.25-.25V6h-3.25A1.75 1.75 0 018.5 4.25V1.5H3.75zM10 1.914L12.586 4.5H10a.5.5 0 01-.5-.5V1.914zM2 1.75C2 .784 2.784 0 3.75 0h5a.75.75 0 01.53.22l4.5 4.5a.75.75 0 01.22.53v8.5A1.75 1.75 0 0112.25 15.5h-9A1.75 1.75 0 012 13.75V1.75z"/></svg></span>';
      html += '<span>' + escapeHtml(node.name) + '</span>';
      html += '</a>';
      html += '</div>';
    }
  }
  return html;
}

function getWebviewHtml(initialTree: TreeNode[] = [], folderLoaded = false): string {
  const initialTreeJson = JSON.stringify(initialTree).replace(/</g, '\\u003c');
  const initialFileListHtml = folderLoaded
    ? (renderStaticTree(initialTree) || '<div class="file-empty"><svg width="24" height="24" viewBox="0 0 16 16" fill="currentColor"><path d="M1.75 1A1.75 1.75 0 000 2.75v10.5C0 14.216.784 15 1.75 15h12.5A1.75 1.75 0 0016 13.25v-8.5A1.75 1.75 0 0014.25 3H7.58L6.08 1.5H1.75zM1.5 2.75c0-.138.112-.25.25-.25h4.08l1.5 1.5h6.92c.138 0 .25.112.25.25v1.25H1.5V2.75zm0 2.75h13v7.75c0 .138-.112.25-.25.25H1.75a.25.25 0 01-.25-.25V5.5z"/></svg><span>未找到支持的文件</span></div>')
    : '<div class="file-empty"><svg width="24" height="24" viewBox="0 0 16 16" fill="currentColor"><path fill-rule="evenodd" clip-rule="evenodd" d="M13.854 4.854a.5.5 0 0 0 0-.708l-3-3a.5.5 0 0 0-.708 0L9.5 1.793 8.354.646a.5.5 0 0 0-.708 0l-3 3a.5.5 0 0 0 0 .708L5.793 5.5l-3.647 3.646a.5.5 0 0 0 0 .708l3 3a.5.5 0 0 0 .708 0L7 11.707l1.146 1.147a.5.5 0 0 0 .708 0l3-3a.5.5 0 0 0 0-.708L10.707 8l3.147-3.146zM10.5 2.207L12.793 4.5H10.5V2.207zM5.5 4.5H3.207L5.5 2.207V4.5zM2.854 9.5l3 3-.708.708-3-3 .708-.708zm10.292 0l-3 3 .708.708 3-3-.708-.708z"/></svg><span>请选择文件夹以加载文件</span></div>';
  return /*html*/ `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<style>
  * {
    margin: 0;
    padding: 0;
    box-sizing: border-box;
  }
  body {
    font-family: var(--vscode-font-family, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif);
    font-size: var(--vscode-font-size, 13px);
    color: var(--vscode-foreground);
    background: var(--vscode-sideBar-background);
    padding: 10px;
    display: flex;
    flex-direction: column;
    height: 100vh;
    overflow: hidden;
  }
  .bottom-section {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-height: 0;
    overflow: hidden;
    margin-top: 4px;
  }
  .bottom-section.collapsed {
    flex: 0 0 auto;
    min-height: 32px;
  }
  label {
    font-size: 11px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.5px;
    color: var(--vscode-descriptionForeground);
    margin-bottom: 8px;
    display: flex;
    align-items: center;
    gap: 6px;
  }
  /* 自定义滚动条 */
  ::-webkit-scrollbar {
    width: 6px;
    height: 6px;
  }
  ::-webkit-scrollbar-track {
    background: transparent;
  }
  ::-webkit-scrollbar-thumb {
    background: var(--vscode-scrollbarSlider-background, rgba(121, 121, 121, 0.25));
    border-radius: 10px;
    transition: background 0.2s;
  }
  ::-webkit-scrollbar-thumb:hover {
    background: var(--vscode-scrollbarSlider-hoverBackground, rgba(121, 121, 121, 0.45));
  }
  ::-webkit-scrollbar-thumb:active {
    background: var(--vscode-scrollbarSlider-activeBackground, rgba(121, 121, 121, 0.6));
  }
  
  button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    padding: 7px 14px;
    border: none;
    border-radius: 6px;
    cursor: pointer;
    font-size: var(--vscode-font-size);
    font-family: var(--vscode-font-family);
    transition: background-color 0.2s, transform 0.1s, box-shadow 0.2s;
    user-select: none;
    font-weight: 500;
  }
  button:active {
    transform: scale(0.97);
  }
  /* 状态 Toast 提示 */
  .status {
    margin-top: 8px;
    font-size: 11px;
    font-weight: 500;
    padding: 6px 10px;
    border-radius: 6px;
    min-height: 28px;
    display: flex;
    align-items: center;
    gap: 6px;
    opacity: 0;
    transform: translateY(5px);
    transition: opacity 0.2s ease, transform 0.2s ease;
  }
  .status.show {
    opacity: 1;
    transform: translateY(0);
  }
  .status.ok {
    background: rgba(78, 201, 176, 0.12);
    color: var(--vscode-gitDecoration-addedResourceForeground, #4ec9b0);
    border: 1px solid rgba(78, 201, 176, 0.25);
  }
  .status.err {
    background: rgba(244, 71, 71, 0.12);
    color: var(--vscode-errorForeground, #f44747);
    border: 1px solid rgba(244, 71, 71, 0.25);
  }
  
  .sep {
    border: none;
    border-top: 1px solid var(--vscode-panel-border, rgba(128, 128, 128, 0.15));
    margin: 8px 0;
  }
  .file-section {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-height: 0;
  }
  .file-header {
    display: flex;
    align-items: center;
    gap: 8px;
    cursor: pointer;
    user-select: none;
    padding: 6px 6px;
    border-radius: 6px;
    transition: background-color 0.2s;
  }
  .file-header:hover {
    background: var(--vscode-list-hoverBackground, rgba(128, 128, 128, 0.1));
  }
  .file-header .arrow {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 14px;
    height: 14px;
    transition: transform 0.2s ease;
    color: var(--vscode-descriptionForeground);
  }
  .file-header .arrow.open {
    transform: rotate(90deg);
  }
  .file-header label {
    margin-bottom: 0;
    cursor: pointer;
    user-select: none;
  }
  .file-body {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-height: 0;
    overflow: hidden;
    margin-top: 6px;
  }
  .file-body.collapsed {
    display: none;
  }
  .search-box {
    width: 100%;
    padding: 6px 10px;
    font-family: var(--vscode-font-family);
    font-size: var(--vscode-font-size);
    color: var(--vscode-input-foreground);
    background: var(--vscode-input-background);
    border: 1px solid var(--vscode-input-border, rgba(128, 128, 128, 0.25));
    border-radius: 6px;
    outline: none;
    margin-bottom: 8px;
    transition: border-color 0.2s, box-shadow 0.2s;
  }
  .search-box:focus {
    border-color: var(--vscode-focusBorder);
    box-shadow: 0 0 0 1px var(--vscode-focusBorder);
  }
  .search-box::placeholder {
    color: var(--vscode-input-placeholderForeground);
  }
  .file-list {
    flex: 1;
    overflow-y: auto;
    border: 1px solid var(--vscode-input-border, rgba(128, 128, 128, 0.15));
    border-radius: 6px;
    background: var(--vscode-input-background);
    padding: 4px 0;
  }
  .tree-node {
    user-select: none;
  }
  details.tree-node > summary {
    list-style: none;
  }
  details.tree-node > summary::-webkit-details-marker {
    display: none;
  }
  .tree-folder, .tree-file {
    padding: 5px 8px;
    cursor: pointer;
    font-size: var(--vscode-font-size);
    font-family: var(--vscode-editor-font-family, monospace);
    color: var(--vscode-foreground);
    display: flex;
    align-items: center;
    gap: 8px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    border-radius: 4px;
    margin: 1px 4px;
    transition: background-color 0.15s, color 0.15s;
    text-decoration: none;
  }
  .tree-folder:hover, .tree-file:hover {
    background: var(--vscode-list-hoverBackground, rgba(128, 128, 128, 0.12));
    color: var(--vscode-list-hoverForeground, var(--vscode-foreground));
  }
  .tree-folder .arrow {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 12px;
    height: 12px;
    transition: transform 0.15s ease;
    color: var(--vscode-descriptionForeground);
  }
  .tree-folder .arrow.open {
    transform: rotate(90deg);
  }
  details[open] > .tree-folder .arrow {
    transform: rotate(90deg);
  }
  .tree-folder .icon, .tree-file .icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }
  .tree-children {
    display: none;
  }
  .tree-children.open {
    display: block;
  }
  details[open] > .tree-children {
    display: block;
  }
  .tree-file.selected {
    background: var(--vscode-list-activeSelectionBackground, rgba(0, 122, 204, 0.3));
    color: var(--vscode-list-activeSelectionForeground, var(--vscode-foreground));
    font-weight: 500;
  }
  .tree-file.selected:hover {
    background: var(--vscode-list-activeSelectionBackground, rgba(0, 122, 204, 0.35));
  }
  .file-empty {
    padding: 32px 16px;
    text-align: center;
    font-size: 11px;
    color: var(--vscode-descriptionForeground);
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 10px;
  }
  .file-empty svg {
    opacity: 0.45;
  }
  .line-bar {
    display: none;
    align-items: center;
    gap: 4px;
    padding: 4px 8px;
    background: var(--vscode-input-background);
    border: 1px solid var(--vscode-input-border, rgba(128, 128, 128, 0.25));
    border-radius: 6px;
    margin-top: 4px;
    flex-shrink: 0;
  }
  .line-bar.active { display: flex; }
  .line-text {
    flex: 1;
    overflow-x: auto;
    white-space: nowrap;
    font-family: var(--vscode-editor-font-family, monospace);
    font-size: var(--vscode-editor-font-size, 13px);
    color: var(--vscode-input-foreground);
    padding: 2px 6px;
    min-width: 0;
    line-height: 20px;
    cursor: grab;
    user-select: none;
    touch-action: none;
  }
  .line-text.dragging {
    cursor: grabbing;
  }
  .line-text::-webkit-scrollbar { height: 3px; }
  .line-ctrl {
    display: flex;
    align-items: center;
    gap: 3px;
    flex-shrink: 0;
  }
  .line-ctrl button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 22px;
    height: 22px;
    border: none;
    border-radius: 4px;
    cursor: pointer;
    background: var(--vscode-button-secondaryBackground, rgba(128, 128, 128, 0.15));
    color: var(--vscode-button-secondaryForeground, var(--vscode-foreground));
    font-size: 10px;
    transition: background-color 0.15s;
  }
  .line-ctrl .line-toggle {
    width: auto;
    min-width: 36px;
    padding: 0 7px;
    font-size: 11px;
  }
  .line-ctrl button:hover {
    background: var(--vscode-button-secondaryHoverBackground, rgba(128, 128, 128, 0.25));
  }
  .line-ctrl input[type="number"] {
    width: 48px;
    height: 22px;
    padding: 0 4px;
    font-family: var(--vscode-editor-font-family, monospace);
    font-size: 11px;
    color: var(--vscode-input-foreground);
    background: var(--vscode-input-background);
    border: 1px solid var(--vscode-input-border, rgba(128, 128, 128, 0.25));
    border-radius: 4px;
    outline: none;
    text-align: center;
  }
  .line-ctrl input[type="number"]:focus {
    border-color: var(--vscode-focusBorder);
  }
  .line-info {
    font-size: 11px;
    color: var(--vscode-descriptionForeground);
    white-space: nowrap;
    padding: 0 2px;
  }
  .sep { display: none !important; }
  .bottom-section { margin-top: 0 !important; }
  .folder-btn {
    margin-left: auto;
    display: inline-flex;
    align-items: center;
    text-decoration: none;
    width: 24px;
    height: 22px;
    justify-content: center;
    padding: 0;
    border: none;
    border-radius: 4px;
    cursor: pointer;
    user-select: none;
    background: var(--vscode-button-secondaryBackground, rgba(128, 128, 128, 0.15));
    color: var(--vscode-button-secondaryForeground, var(--vscode-foreground));
    font-size: 11px;
    transition: background-color 0.15s;
    flex-shrink: 0;
    position: relative;
    z-index: 10;
  }
  .folder-btn:hover {
    background: var(--vscode-button-secondaryHoverBackground, rgba(128, 128, 128, 0.25));
  }
  .folder-btn:active {
    transform: scale(0.95);
  }
</style>
</head>
<body>
  <div id="js-status" style="background:#f44747;color:#fff;padding:8px 12px;font-size:12px;position:fixed;top:0;left:0;right:0;z-index:9999;text-align:center;">⚠ JavaScript 未加载 (v1.0.0)</div>
  <div id="toast-status" style="position:fixed;top:8px;left:50%;transform:translateX(-50%);background:#4ec9b0;color:#000;padding:8px 16px;border-radius:6px;font-size:12px;z-index:9998;display:none;box-shadow:0 2px 8px rgba(0,0,0,0.3);"></div>
  <script>document.getElementById('js-status').style.display='none';</script>
  <div style="position:fixed;bottom:2px;right:4px;font-size:9px;color:#666;z-index:9998;">v1.0.0</div>
  <div class="bottom-section">
    <div class="file-section">
      <div class="file-header" id="fileHeader">
        <span class="arrow open" id="fileArrow">
          <svg width="10" height="10" viewBox="0 0 16 16" fill="currentColor"><path d="M5.72 3.47a.75.75 0 011.06 0l4.5 4.5a.75.75 0 010 1.06l-4.5 4.5a.75.75 0 01-1.06-1.06L9.69 8 5.72 4.53a.75.75 0 010-1.06z"/></svg>
        </span>
        <label>文件列表</label>
        <a class="folder-btn" id="folderBtn" href="command:lineLens.openFolder" title="选择文件夹">
          <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M1.75 1A1.75 1.75 0 000 2.75v10.5C0 14.216.784 15 1.75 15h12.5A1.75 1.75 0 0016 13.25v-8.5A1.75 1.75 0 0014.25 3H7.58L6.08 1.5H1.75zM1.5 2.75c0-.138.112-.25.25-.25h4.08l1.5 1.5h6.92c.138 0 .25.112.25.25v1.25H1.5V2.75zm0 2.75h13v7.75c0 .138-.112.25-.25.25H1.75a.25.25 0 01-.25-.25V5.5z"/></svg>
        </a>
      </div>
      <div class="file-body" id="fileBody">
        <input type="text" class="search-box" id="searchBox" placeholder="搜索文件...">
        <div class="file-list" id="fileList">${initialFileListHtml}</div>
      </div>
      <div class="line-bar" id="lineBar">
        <div class="line-text" id="lineText"></div>
        <div class="line-ctrl">
          <button id="lineLeftBtn" title="向左滚动">◀</button>
          <button id="lineRightBtn" title="向右滚动">▶</button>
          <button id="lineUpBtn" title="上一行">▲</button>
          <button id="lineDownBtn" title="下一行">▼</button>
          <input type="number" id="lineJumpInput" min="1" value="1" title="输入行号回车跳转">
          <span class="line-info" id="lineInfo"></span>
          <button class="line-toggle" id="lineToggleBtn" title="显示/隐藏">隐藏</button>
        </div>
      </div>
    </div>
  </div>
  <script>
    const vscode = acquireVsCodeApi();
    if (!vscode || typeof vscode.postMessage !== 'function') {
      document.body.innerHTML = '<div style="padding:20px;color:red;">错误: vscode API 不可用</div>';
    }
    const status = document.getElementById('status');
    const fileList = document.getElementById('fileList');
    const searchBox = document.getElementById('searchBox');
    const fileHeader = document.getElementById('fileHeader');
    const fileArrow = document.getElementById('fileArrow');
    const fileBody = document.getElementById('fileBody');
    const bottomSection = document.querySelector('.bottom-section');
    let fullTree = ${initialTreeJson};
    let fileSectionOpen = true;
    const lineBar = document.getElementById('lineBar');
    const lineText = document.getElementById('lineText');
    const lineLeftBtn = document.getElementById('lineLeftBtn');
    const lineRightBtn = document.getElementById('lineRightBtn');
    const lineUpBtn = document.getElementById('lineUpBtn');
    const lineDownBtn = document.getElementById('lineDownBtn');
    const lineJumpInput = document.getElementById('lineJumpInput');
    const lineInfo = document.getElementById('lineInfo');
    const lineToggleBtn = document.getElementById('lineToggleBtn');
    let fileLines = [];
    let currentLineIdx = 0;
    
    const toastStatus = document.getElementById('toast-status');
    let statusTimeout;
    function show(m, t) {
      const okIcon = '<svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor"><path d="M13.78 4.22a.75.75 0 010 1.06l-7.25 7.25a.75.75 0 01-1.06 0L2.22 9.28a.75.75 0 011.06-1.06L6 10.94l6.72-6.72a.75.75 0 011.06 0z"/></svg>';
      const errIcon = '<svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor"><path d="M8 15a7 7 0 110-14 7 7 0 010 14zm0 1A8 8 0 108 0a8 8 0 000 16zM6.22 5.22a.75.75 0 00-1.06 1.06L6.94 8l-1.78 1.72a.75.75 0 101.06 1.06L8 9.06l1.72 1.78a.75.75 0 101.06-1.06L9.06 8l1.78-1.72a.75.75 0 00-1.06-1.06L8 6.94 6.22 5.22z"/></svg>';
      if (status) {
        status.innerHTML = (t === 'ok' ? okIcon : errIcon) + '<span>' + escHtml(m) + '</span>';
        status.className = 'status ' + t + ' show';
      }
      if (toastStatus) {
        toastStatus.textContent = (t === 'ok' ? '✓ ' : '✗ ') + m;
        toastStatus.style.background = t === 'ok' ? '#4ec9b0' : '#f44747';
        toastStatus.style.color = t === 'ok' ? '#000' : '#fff';
        toastStatus.style.display = 'block';
      }
      clearTimeout(statusTimeout);
      statusTimeout = setTimeout(() => {
        if (status) { status.classList.remove('show'); }
        if (toastStatus) { toastStatus.style.display = 'none'; }
      }, 3000);
    }

    document.getElementById('folderBtn').addEventListener('click',(e)=>{
      e.stopPropagation();
    });
    
    function updateLineViewer() {
      if (!fileLines.length) { lineBar.classList.remove('active'); return; }
      lineBar.classList.add('active');
      const txt = fileLines[currentLineIdx] || '';
      lineText.textContent = txt || '\u00a0';
      lineText.scrollLeft = 0;
      lineJumpInput.value = currentLineIdx + 1;
      lineJumpInput.max = fileLines.length;
      lineInfo.textContent = (currentLineIdx + 1) + ' / ' + fileLines.length;
    }
    lineLeftBtn.addEventListener('click', () => { lineText.scrollBy({ left: -100, behavior: 'smooth' }); });
    lineRightBtn.addEventListener('click', () => { lineText.scrollBy({ left: 100, behavior: 'smooth' }); });
    let isLineDragging = false;
    let lineDragStartX = 0;
    let lineDragStartScroll = 0;
    lineText.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      isLineDragging = true;
      lineDragStartX = e.clientX;
      lineDragStartScroll = lineText.scrollLeft;
      lineText.classList.add('dragging');
      lineText.setPointerCapture(e.pointerId);
    });
    lineText.addEventListener('pointermove', (e) => {
      if (!isLineDragging) return;
      lineText.scrollLeft = lineDragStartScroll - (e.clientX - lineDragStartX);
    });
    function stopLineDrag(e) {
      if (!isLineDragging) return;
      isLineDragging = false;
      lineText.classList.remove('dragging');
      if (lineText.hasPointerCapture(e.pointerId)) {
        lineText.releasePointerCapture(e.pointerId);
      }
    }
    lineText.addEventListener('pointerup', stopLineDrag);
    lineText.addEventListener('pointercancel', stopLineDrag);
    lineText.addEventListener('mousedown', (e) => {
      if (e.button !== 0 || isLineDragging) return;
      isLineDragging = true;
      lineDragStartX = e.clientX;
      lineDragStartScroll = lineText.scrollLeft;
      lineText.classList.add('dragging');
    });
    window.addEventListener('mousemove', (e) => {
      if (!isLineDragging) return;
      lineText.scrollLeft = lineDragStartScroll - (e.clientX - lineDragStartX);
    });
    window.addEventListener('mouseup', () => {
      if (!isLineDragging) return;
      isLineDragging = false;
      lineText.classList.remove('dragging');
    });
    lineUpBtn.addEventListener('click', () => { if (currentLineIdx > 0) { currentLineIdx--; updateLineViewer(); } });
    lineDownBtn.addEventListener('click', () => { if (currentLineIdx < fileLines.length - 1) { currentLineIdx++; updateLineViewer(); } });
    lineJumpInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        const n = parseInt(lineJumpInput.value);
        if (n >= 1 && n <= fileLines.length) { currentLineIdx = n - 1; updateLineViewer(); }
      }
    });
    let lineBarVisible = true;
    lineToggleBtn.addEventListener('click', () => {
      lineBarVisible = !lineBarVisible;
      const els = [lineText, lineLeftBtn, lineRightBtn, lineUpBtn, lineDownBtn, lineJumpInput, lineInfo];
      els.forEach(el => { el.style.display = lineBarVisible ? '' : 'none'; });
      lineToggleBtn.textContent = lineBarVisible ? '隐藏' : '显示';
    });
    
    fileHeader.addEventListener('click',(e)=>{
      if(e.target.closest('.folder-btn'))return;
      fileSectionOpen=!fileSectionOpen;
      fileArrow.classList.toggle('open',fileSectionOpen);
      fileBody.classList.toggle('collapsed',!fileSectionOpen);
      bottomSection.classList.toggle('collapsed',!fileSectionOpen);
    });
    
    let currentActiveFile = '';
    
    function highlightActiveFile() {
      if (!currentActiveFile) return;
      document.querySelectorAll('.tree-file').forEach(el => {
        el.classList.toggle('selected', el.dataset.file === currentActiveFile);
      });
    }
    
    const chevronSvg = '<svg width="10" height="10" viewBox="0 0 16 16" fill="currentColor"><path d="M5.72 3.47a.75.75 0 011.06 0l4.5 4.5a.75.75 0 010 1.06l-4.5 4.5a.75.75 0 01-1.06-1.06L9.69 8 5.72 4.53a.75.75 0 010-1.06z"/></svg>';
    const folderIcon = '<svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M1.75 1A1.75 1.75 0 000 2.75v10.5C0 14.216.784 15 1.75 15h12.5A1.75 1.75 0 0016 13.25v-8.5A1.75 1.75 0 0014.25 3H7.58L6.08 1.5H1.75zM1.5 2.75c0-.138.112-.25.25-.25h4.08l1.5 1.5h6.92c.138 0 .25.112.25.25v1.25H1.5V2.75zm0 2.75h13v7.75c0 .138-.112.25-.25.25H1.75a.25.25 0 01-.25-.25V5.5z"/></svg>';
    
    function getFileIcon(name) {
      const ext = name.split('.').pop().toLowerCase();
      let color = 'var(--vscode-symbolIcon-fileForeground, var(--vscode-foreground))';
      let path = '<path d="M3.75 1.5a.25.25 0 00-.25.25v12.5c0 .138.112.25.25.25h9.5c.138 0 .25-.112.25-.25V6h-3.25A1.75 1.75 0 018.5 4.25V1.5H3.75zM10 1.914L12.586 4.5H10a.5.5 0 01-.5-.5V1.914zM2 1.75C2 .784 2.784 0 3.75 0h5a.75.75 0 01.53.22l4.5 4.5a.75.75 0 01.22.53v8.5A1.75 1.75 0 0112.25 15.5h-9A1.75 1.75 0 012 13.75V1.75z"/>';
      
      if (ext === 'ts' || ext === 'tsx') {
        color = '#3178c6';
        return '<span class="icon" style="color:'+color+'"><svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M13.75 1.5a.25.25 0 00-.25.25v12.5c0 .138.112.25.25.25h2a.25.25 0 00.25-.25V1.75a.25.25 0 00-.25-.25h-2z M2 1.75C2 .784 2.784 0 3.75 0h5a.75.75 0 01.53.22l4.5 4.5a.75.75 0 01.22.53v8.5A1.75 1.75 0 0112.25 15.5h-9A1.75 1.75 0 012 13.75V1.75zM10 1.914L12.586 4.5H10a.5.5 0 01-.5-.5V1.914z M3.5 5.5h4v1.2h-1.4v4.8H4.7V6.7H3.3V5.5z M8.5 8.7h1.4c0 .3.1.5.3.6.2.1.5.2.8.2.4 0 .7-.1.8-.3.1-.2.2-.4.2-.7 0-.3-.1-.5-.3-.6-.2-.1-.5-.2-.9-.3-.5-.1-.9-.3-1.1-.5s-.3-.6-.3-1.1c0-.5.2-.9.5-1.2.4-.3.9-.4 1.5-.4.6 0 1.1.1 1.4.4.3.3.5.7.5 1.3h-1.4c0-.3-.1-.5-.2-.6-.2-.1-.4-.2-.7-.2-.3 0-.5.1-.6.2s-.2.3-.2.5c0 .2.1.4.3.5.2.1.5.2.9.3.5.1.9.3 1.1.5s.3.6.3 1.1c0 .5-.2.9-.6 1.2s-.9.4-1.6.4c-.7 0-1.2-.1-1.6-.4s-.5-.8-.5-1.4z"/></svg></span>';
      } else if (ext === 'js' || ext === 'jsx') {
        color = '#f7df1e';
        return '<span class="icon" style="color:'+color+'"><svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M2 1.75C2 .784 2.784 0 3.75 0h5a.75.75 0 01.53.22l4.5 4.5a.75.75 0 01.22.53v8.5A1.75 1.75 0 0112.25 15.5h-9A1.75 1.75 0 012 13.75V1.75zM10 1.914L12.586 4.5H10a.5.5 0 01-.5-.5V1.914z M4 9.2h1.4c0 .4-.1.6-.3.7s-.4.2-.7.2c-.4 0-.7-.1-.9-.3-.1-.1-.2-.4-.2-.8V5.5h1.2v3.3c0 .2.1.3.2.3.1 0 .2 0 .2-.1.1 0 .1-.1.1-.3V9.2zm2.5-.5h1.4c0 .3.1.5.3.6.2.1.5.2.8.2.4 0 .7-.1.8-.3.1-.2.2-.4.2-.7 0-.3-.1-.5-.3-.6-.2-.1-.5-.2-.9-.3-.5-.1-.9-.3-1.1-.5s-.3-.6-.3-1.1c0-.5.2-.9.5-1.2.4-.3.9-.4 1.5-.4.6 0 1.1.1 1.4.4.3.3.5.7.5 1.3h-1.4c0-.3-.1-.5-.2-.6-.2-.1-.4-.2-.7-.2-.3 0-.5.1-.6.2s-.2.3-.2.5c0 .2.1.4.3.5.2.1.5.2.9.3.5.1.9.3 1.1.5s.3.6.3 1.1c0 .5-.2.9-.6 1.2s-.9.4-1.6.4c-.7 0-1.2-.1-1.6-.4s-.5-.8-.5-1.4z"/></svg></span>';
      } else if (ext === 'json') {
        color = '#cbcb41';
        return '<span class="icon" style="color:'+color+'"><svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M4.5 2.75a.25.25 0 00-.25.25v3.66c0 .48-.26.92-.68 1.15l-1.07.59 1.07.59c.42.23.68.67.68 1.15v3.66c0 .138.112.25.25.25h1a.75.75 0 010 1.5h-1A1.75 1.75 0 013 13.75v-3.268c0-.62-.338-1.192-.884-1.488l-.866-.479.866-.479A1.752 1.752 0 013 6.553V3.25C3 2.284 3.784 1.5 4.5 1.5h1a.75.75 0 010 1.5h-1zm7 0a.75.75 0 010-1.5h1C13.216 1.5 14 2.284 14 3.25v3.303c0 .62.338 1.192.884 1.488l.866.479-.866.479A1.752 1.752 0 0114 9.447v3.268c0 .966-.784 1.75-1.75 1.75h-1a.75.75 0 010-1.5h1a.25.25 0 00.25-.25v-3.66c0-.48.26-.92.68-1.15l1.07-.59-1.07-.59a1.303 1.303 0 01-.68-1.15V3a.25.25 0 00-.25-.25h-1z"/></svg></span>';
      } else if (ext === 'md') {
        color = '#4ea1e8';
        return '<span class="icon" style="color:'+color+'"><svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M14.5 3H1.5C.67 3 0 3.67 0 4.5v7c0 .83.67 1.5 1.5 1.5h13c.83 0 1.5-.67 1.5-1.5v-7c0-.83-.67-1.5-1.5-1.5zm-8 7.5H5V8.25L3.5 10L2 8.25v2.25H.5v-5H2l1.5 2L5 5.5h1.5v5zm6.25-1.5v1.5H11.25V9H10V7.5h1.25V6h1.5v1.5H14V9h-1.25z"/></svg></span>';
      } else if (ext === 'html') {
        color = '#e44d26';
        return '<span class="icon" style="color:'+color+'"><svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M5.632 10.37L3.435 8.16l2.197-2.21.712.705-1.493 1.505 1.493 1.505-.712.705zm4.736 0l.712-.705 1.493-1.505-1.493-1.505-.712.705 2.197 2.21-2.197 2.21zm-2.072.825l-.946-.17 1.956-6.19.946.17-1.956 6.19z"/></svg></span>';
      } else if (ext === 'css' || ext === 'scss' || ext === 'less') {
        color = '#264de4';
        return '<span class="icon" style="color:'+color+'"><svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M8 1.5c-3.58 0-6.5 2.92-6.5 6.5s2.92 6.5 6.5 6.5 6.5-2.92 6.5-6.5-2.92-6.5-6.5-6.5zm0 1.2c2.92 0 5.3 2.38 5.3 5.3S10.92 13.3 8 13.3 2.7 10.92 2.7 8s2.38-5.3 5.3-5.3zm-1.8 3.5h3.6V7.4H6.2v1.2h3.6v1.2H5v-3.6z"/></svg></span>';
      } else if (ext === 'py') {
        color = '#3572a5';
        return '<span class="icon" style="color:'+color+'"><svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M8 0a4 4 0 00-4 4v1H3a3 3 0 00-3 3v4a3 3 0 003 3h1v-1a3 3 0 013-3h4a3 3 0 003-3V4a4 4 0 00-4-4H8zm0 1.5h1a2.5 2.5 0 012.5 2.5v1.5a1 1 0 01-1 1H7.5A1.5 1.5 0 006 8v1.5H4.5A1.5 1.5 0 003 11v1a1.5 1.5 0 01-1.5-1.5v-4A1.5 1.5 0 013 5h2a2.5 2.5 0 012.5-2.5V1.5H8zm.5 1.5a.75.75 0 110 1.5.75.75 0 010-1.5z"/></svg></span>';
      }
      return '<span class="icon" style="color:'+color+'; opacity:0.85"><svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor">'+path+'</svg></span>';
    }
    
    searchBox.addEventListener('input',()=>{
      const html=renderTree(fullTree,searchBox.value.trim().toLowerCase());
      fileList.innerHTML=html||'<div class="file-empty"><svg width="24" height="24" viewBox="0 0 16 16" fill="currentColor"><path d="M11.742 10.344a6.5 6.5 0 1 0-1.397 1.398h-.001c.03.04.062.078.098.115l3.85 3.85a1 1 0 0 0 1.415-1.414l-3.85-3.85a1.007 1.007 0 0 0-.115-.1zM12 6.5a5.5 5.5 0 1 1-11 0 5.5 5.5 0 0 1 11 0z"/></svg><span>无匹配文件</span></div>';
      highlightActiveFile();
    });
    
    function renderTree(nodes,filter,depth){
      depth=depth||0;
      let html='';
      for(const n of nodes){
        if(n.type==='directory'){
          const childHtml=renderTree(n.children||[],filter,depth+1);
          if(!childHtml)continue;
          const open=!!filter;
          const indent=depth*12;
          html+='<details class="tree-node"'+(open?' open':'')+'>';
          html+='<summary class="tree-folder" style="padding-left:'+(8+indent)+'px" data-path="'+escHtml(n.path)+'">';
          html+='<span class="arrow'+(open?' open':'')+'">'+chevronSvg+'</span>';
          html+='<span class="icon" style="color:var(--vscode-symbolIcon-folderForeground, #e2b353)">'+folderIcon+'</span>';
          html+='<span>'+escHtml(n.name)+'</span>';
          html+='</summary>';
          html+='<div class="tree-children">'+childHtml+'</div>';
          html+='</details>';
        }else{
          if(filter&&!n.path.toLowerCase().includes(filter)&&!n.name.toLowerCase().includes(filter))continue;
          const indent=depth*12;
          const paddingLeft = 8 + indent + 18;
          const href = 'command:lineLens.readFile?' + encodeURIComponent(JSON.stringify([n.path]));
          html+='<div class="tree-node">';
          html+='<a class="tree-file" href="'+href+'" style="padding-left:'+paddingLeft+'px" data-file="'+escHtml(n.path)+'">';
          html+=getFileIcon(n.name);
          html+='<span>'+escHtml(n.name)+'</span>';
          html+='</a>';
          html+='</div>';
        }
      }
      return html;
    }
    
    function escHtml(s){return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;')}
    
    function findTreeTarget(start, className) {
      let el = start;
      while (el && el !== fileList) {
        if (el.classList && el.classList.contains(className)) return el;
        el = el.parentElement;
      }
      return null;
    }
    
    fileList.addEventListener('click',e=>{
      const file=findTreeTarget(e.target,'tree-file');
      if(file){
        document.querySelectorAll('.tree-file').forEach(el => el.classList.remove('selected'));
        file.classList.add('selected');
        currentActiveFile = file.dataset.file;
        vscode.postMessage({type:'readFile',file:file.dataset.file});
      }
    });
    
    window.addEventListener('message',e=>{
      const m=e.data;
      if(m.type==='error'){show(m.text,'err');}
      if(m.type==='fileList'){
        fullTree=m.tree||[];
        if(!fullTree.length){
          fileList.innerHTML='<div class="file-empty"><svg width="24" height="24" viewBox="0 0 16 16" fill="currentColor"><path d="M1.75 1A1.75 1.75 0 000 2.75v10.5C0 14.216.784 15 1.75 15h12.5A1.75 1.75 0 0016 13.25v-8.5A1.75 1.75 0 0014.25 3H7.58L6.08 1.5H1.75zM1.5 2.75c0-.138.112-.25.25-.25h4.08l1.5 1.5h6.92c.138 0 .25.112.25.25v1.25H1.5V2.75zm0 2.75h13v7.75c0 .138-.112.25-.25.25H1.75a.25.25 0 01-.25-.25V5.5z"/></svg><span>请选择文件夹以加载文件</span></div>';
          return;
        }
        fileList.innerHTML=renderTree(fullTree,searchBox.value.trim().toLowerCase());
        highlightActiveFile();
      }
      if(m.type==='fileContent'){
        fileLines = m.content.split('\n');
        currentLineIdx = 0;
        updateLineViewer();
        if(m.file){
          currentActiveFile = m.file;
          highlightActiveFile();
        }
      }
    });
    if (${folderLoaded ? 'true' : 'false'}) {
      const html=renderTree(fullTree,searchBox.value.trim().toLowerCase());
      if(html)fileList.innerHTML=html;
      highlightActiveFile();
    } else {
      try {
        vscode.postMessage({type:'listFiles'});
      } catch (err) {
        console.error('[CI] 发送 listFiles 失败:', err);
      }
    }
  </script>
</body>
</html>`;
}

class LineLensPanel implements vscode.WebviewViewProvider {
  static readonly viewType = 'lineLens.panel';
  private view?: vscode.WebviewView;
  private selectedFolder?: string;
  private lastFile?: string;
  private readonly firstLineStatus: vscode.StatusBarItem;
  private readonly prevLineStatus: vscode.StatusBarItem;
  private readonly nextLineStatus: vscode.StatusBarItem;
  private readonly jumpLineStatus: vscode.StatusBarItem;
  private readonly scrollLeftStatus: vscode.StatusBarItem;
  private readonly scrollRightStatus: vscode.StatusBarItem;
  private readonly toggleLineStatus: vscode.StatusBarItem;
  private currentFileLines: string[] = [];
  private currentLineIndex = 0;
  private currentFilePath?: string;
  private linePreviewVisible = true;
  private linePreviewOffset = 0;

  constructor(private readonly context: vscode.ExtensionContext) {
    this.selectedFolder = this.context.globalState.get<string>('lineLens.lastFolder');
    this.lastFile = this.context.globalState.get<string>('lineLens.lastFile');
    this.firstLineStatus = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
    this.firstLineStatus.name = 'Line Lens File Preview';
    this.prevLineStatus = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 99);
    this.prevLineStatus.name = 'Line Lens Previous Line';
    this.prevLineStatus.text = '$(chevron-up)';
    this.prevLineStatus.tooltip = '上一行';
    this.prevLineStatus.command = 'lineLens.previousLine';
    this.nextLineStatus = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 98);
    this.nextLineStatus.name = 'Line Lens Next Line';
    this.nextLineStatus.text = '$(chevron-down)';
    this.nextLineStatus.tooltip = '下一行';
    this.nextLineStatus.command = 'lineLens.nextLine';
    this.jumpLineStatus = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 97);
    this.jumpLineStatus.name = 'Line Lens Jump Line';
    this.jumpLineStatus.text = '$(go-to-file)';
    this.jumpLineStatus.tooltip = '跳转到行';
    this.jumpLineStatus.command = 'lineLens.jumpLine';
    this.scrollLeftStatus = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 96);
    this.scrollLeftStatus.name = 'Line Lens Scroll Line Left';
    this.scrollLeftStatus.text = '$(chevron-left)';
    this.scrollLeftStatus.tooltip = '向左滑动行内容';
    this.scrollLeftStatus.command = 'lineLens.scrollLineLeft';
    this.scrollRightStatus = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 95);
    this.scrollRightStatus.name = 'Line Lens Scroll Line Right';
    this.scrollRightStatus.text = '$(chevron-right)';
    this.scrollRightStatus.tooltip = '向右滑动行内容';
    this.scrollRightStatus.command = 'lineLens.scrollLineRight';
    this.toggleLineStatus = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 94);
    this.toggleLineStatus.name = 'Line Lens Toggle Line Preview';
    this.toggleLineStatus.command = 'lineLens.toggleLinePreview';
    this.context.subscriptions.push(this.firstLineStatus, this.prevLineStatus, this.nextLineStatus, this.jumpLineStatus, this.scrollLeftStatus, this.scrollRightStatus, this.toggleLineStatus);
  }

  resolveWebviewView(wv: vscode.WebviewView): void {
    log('resolveWebviewView called');
    this.view = wv;
    wv.webview.options = { enableScripts: true, enableCommandUris: true };
    wv.webview.onDidReceiveMessage(async (msg) => {
      log('Received message: ' + JSON.stringify(msg));
      vscode.window.showInformationMessage('[CI] 收到消息: ' + msg.type);
      try {
        if (msg.type === 'listFiles') await this.sendFileList();
        else if (msg.type === 'readFile') await this.readFile(msg.file);
        else if (msg.type === 'openFolder') await this.openFolder();
        else { log('Unknown message type: ' + msg.type); }
      } catch (e: any) {
        log('Error handling message: ' + msg.type + ' - ' + (e?.message ?? e));
        vscode.window.showErrorMessage('[CI] 消息处理错误: ' + (e?.message ?? e));
      }
    });
    wv.webview.html = getWebviewHtml();
    if (this.selectedFolder) {
      void this.sendFileList();
    }
  }

  async openFolder(): Promise<void> {
    log('openFolder called');
    try {
      const uris = await vscode.window.showOpenDialog({
        canSelectFiles: false,
        canSelectFolders: true,
        canSelectMany: false,
        openLabel: '选择文件夹',
      });
      log('showOpenDialog result: ' + (uris?.map(u => u.fsPath) ?? 'cancelled'));
      if (!uris || !uris.length) {
        log('openFolder cancelled by user');
        return;
      }
      this.selectedFolder = uris[0].fsPath;
      log('Selected folder: ' + this.selectedFolder);
      await this.context.globalState.update('lineLens.lastFolder', this.selectedFolder);
      await this.sendFileList();
    } catch (e: any) {
      log('openFolder error: ' + (e?.message ?? e));
      this.err('打开文件夹失败: ' + (e?.message ?? e));
    }
  }

  private async sendFileList(): Promise<void> {
    const dir = this.selectedFolder ?? vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    if (!dir) {
      await this.openFolder();
      return;
    }
    const exts = new Set(['.txt', '.md', '.json', '.yaml', '.yml', '.csv', '.ts', '.js', '.vue', '.jsx', '.tsx', '.css', '.scss', '.less', '.html', '.xml', '.py', '.rb', '.go', '.rs', '.java', '.c', '.cpp', '.h', '.sh', '.pdf']);
    const ignoreDirs = new Set(['node_modules', '.git', '.vscode', 'dist', 'build', '.next', '__pycache__']);

    const collectTree = (currentDir: string, relativePath: string = '', depth: number = 0): TreeNode[] => {
      if (depth > 5) return [];
      try {
        const entries = fs.readdirSync(currentDir, { withFileTypes: true });
        const nodes: TreeNode[] = [];
        for (const entry of entries) {
          const relPath = relativePath ? `${relativePath}/${entry.name}` : entry.name;
          if (entry.isDirectory()) {
            if (ignoreDirs.has(entry.name)) continue;
            const children = collectTree(path.join(currentDir, entry.name), relPath, depth + 1);
            if (children.length > 0) {
              nodes.push({ name: entry.name, path: relPath, type: 'directory', children });
            }
          } else if (entry.isFile() && exts.has(path.extname(entry.name).toLowerCase())) {
            nodes.push({ name: entry.name, path: relPath, type: 'file' });
          }
        }
        nodes.sort((a, b) => {
          if (a.type !== b.type) return a.type === 'directory' ? -1 : 1;
          return a.name.localeCompare(b.name);
        });
        return nodes;
      } catch {
        return [];
      }
    };

    try {
      const tree = collectTree(dir);
      log('sendFileList: ' + tree.length + ' root nodes from ' + dir);
      if (this.view) {
        this.view.webview.html = getWebviewHtml(tree, true);
      }
      if (this.lastFile) {
        const fullPath = path.join(dir, this.lastFile);
        if (fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
          this.readFile(this.lastFile);
        }
      }
    } catch {
      this.view?.webview.postMessage({ type: 'fileList', tree: [] });
    }
  }

  async readFile(fileName: string): Promise<void> {
    const dir = this.selectedFolder ?? vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    if (!dir) { this.err('没有打开的工作区或未选择文件夹'); return; }
    try {
      const fullPath = path.join(dir, fileName);
      const ext = path.extname(fileName).toLowerCase();
      let content: string;
      let lineCount = 0;
      let isPdf = false;
      if (ext === '.pdf') {
        const buffer = fs.readFileSync(fullPath);
        content = await extractPdfText(buffer);
        isPdf = true;
        lineCount = content.split('\n').filter((l: string) => l.trim().length > 0).length;
      } else {
        content = fs.readFileSync(fullPath, 'utf-8');
      }
      log('readFile: ' + fileName + ' (' + content.length + ' chars)');
      this.currentFileLines = content.split(/\r?\n/);
      this.currentLineIndex = 0;
      this.linePreviewOffset = 0;
      this.currentFilePath = fullPath;
      this.updateStatusLine();
      this.lastFile = fileName;
      this.context.globalState.update('lineLens.lastFile', fileName);
      this.view?.webview.postMessage({ type: 'fileContent', content, file: fileName, lineCount, isPdf });
    } catch (e: any) {
      this.err('读取文件失败: ' + fileName + (e?.message ? ' (' + e.message + ')' : ''));
    }
  }

  private err(t: string): void {
    this.view?.webview.postMessage({ type: 'error', text: t });
  }

  previousLine(): void {
    if (!this.currentFileLines.length) return;
    if (this.currentLineIndex > 0) {
      this.currentLineIndex--;
      this.linePreviewOffset = 0;
      this.updateStatusLine();
    }
  }

  nextLine(): void {
    if (!this.currentFileLines.length) return;
    if (this.currentLineIndex < this.currentFileLines.length - 1) {
      this.currentLineIndex++;
      this.linePreviewOffset = 0;
      this.updateStatusLine();
    }
  }

  async jumpLine(): Promise<void> {
    if (!this.currentFileLines.length) return;
    const input = await vscode.window.showInputBox({
      prompt: '跳转到行',
      placeHolder: '1 - ' + this.currentFileLines.length,
      value: String(this.currentLineIndex + 1),
      validateInput: (value) => {
        const n = Number(value);
        if (!Number.isInteger(n) || n < 1 || n > this.currentFileLines.length) {
          return '请输入 1 到 ' + this.currentFileLines.length + ' 之间的整数';
        }
        return undefined;
      },
    });
    if (!input) return;
    this.currentLineIndex = Number(input) - 1;
    this.linePreviewOffset = 0;
    this.updateStatusLine();
  }

  scrollLineLeft(): void {
    if (!this.currentFileLines.length) return;
    this.linePreviewOffset = Math.max(0, this.linePreviewOffset - 20);
    this.updateStatusLine();
  }

  scrollLineRight(): void {
    if (!this.currentFileLines.length) return;
    const line = this.currentFileLines[this.currentLineIndex]?.trim() || '(空行)';
    this.linePreviewOffset = Math.min(Math.max(0, line.length - 1), this.linePreviewOffset + 20);
    this.updateStatusLine();
  }

  toggleLinePreview(): void {
    if (!this.currentFileLines.length) return;
    this.linePreviewVisible = !this.linePreviewVisible;
    this.updateStatusLine();
  }

  private updateStatusLine(): void {
    if (!this.currentFileLines.length) {
      this.firstLineStatus.hide();
      this.prevLineStatus.hide();
      this.nextLineStatus.hide();
      this.jumpLineStatus.hide();
      this.scrollLeftStatus.hide();
      this.scrollRightStatus.hide();
      this.toggleLineStatus.hide();
      void vscode.commands.executeCommand('setContext', 'lineLens.linePreviewReady', false);
      return;
    }
    void vscode.commands.executeCommand('setContext', 'lineLens.linePreviewReady', true);
    this.toggleLineStatus.text = this.linePreviewVisible ? '$(eye-closed) 隐藏' : '$(eye) 显示';
    this.toggleLineStatus.tooltip = this.linePreviewVisible ? '隐藏行内容' : '显示行内容';
    this.toggleLineStatus.show();
    if (!this.linePreviewVisible) {
      this.firstLineStatus.hide();
      this.prevLineStatus.hide();
      this.nextLineStatus.hide();
      this.jumpLineStatus.hide();
      this.scrollLeftStatus.hide();
      this.scrollRightStatus.hide();
      return;
    }
    const line = this.currentFileLines[this.currentLineIndex] ?? '';
    const preview = (line.trim() || '(空行)').replace(/\$\(/g, '$ (');
    this.linePreviewOffset = Math.min(this.linePreviewOffset, Math.max(0, preview.length - 1));
    const visiblePreview = preview.slice(this.linePreviewOffset);
    const shortPreview = (this.linePreviewOffset > 0 ? '...' : '') + (visiblePreview.length > 120 ? visiblePreview.slice(0, 117) + '...' : visiblePreview);
    this.firstLineStatus.text = '$(file-text) ' + (this.currentLineIndex + 1) + '/' + this.currentFileLines.length + ' ' + shortPreview;
    this.firstLineStatus.tooltip = undefined;
    this.firstLineStatus.command = 'lineLens.scrollLineRight';
    this.firstLineStatus.show();
    this.prevLineStatus.show();
    this.nextLineStatus.show();
    this.jumpLineStatus.show();
    this.scrollLeftStatus.show();
    this.scrollRightStatus.show();
  }
}

export function activate(ctx: vscode.ExtensionContext): void {
  outputChannel = vscode.window.createOutputChannel('Line Lens');
  log('Extension activated');
  const panel = new LineLensPanel(ctx);
  ctx.subscriptions.push(
    vscode.window.registerWebviewViewProvider(LineLensPanel.viewType, panel, {
      webviewOptions: { retainContextWhenHidden: true },
    })
  );
  ctx.subscriptions.push(
    vscode.commands.registerCommand('lineLens.openFolder', () => panel.openFolder()),
    vscode.commands.registerCommand('lineLens.readFile', (fileName: string) => panel.readFile(fileName)),
    vscode.commands.registerCommand('lineLens.previousLine', () => panel.previousLine()),
    vscode.commands.registerCommand('lineLens.nextLine', () => panel.nextLine()),
    vscode.commands.registerCommand('lineLens.jumpLine', () => panel.jumpLine()),
    vscode.commands.registerCommand('lineLens.scrollLineLeft', () => panel.scrollLineLeft()),
    vscode.commands.registerCommand('lineLens.scrollLineRight', () => panel.scrollLineRight()),
    vscode.commands.registerCommand('lineLens.toggleLinePreview', () => panel.toggleLinePreview())
  );
}

export function deactivate(): void {}
