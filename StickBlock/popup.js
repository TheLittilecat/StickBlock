"use strict";
const pick = document.getElementById("pick");
let tabId;

function render(state) {
  pick.disabled = !state;
  pick.setAttribute("aria-checked", String(Boolean(state?.active)));
  pick.title = !state ? "此页受浏览器保护或未获授权" :
    state.active ? "关闭本页手动拦截（Esc）" : "点击页面元素将其击碎，Ctrl+Z 撤销";
}

async function init() {
  try {
    const [tab] = await chrome.tabs.query({active:true, currentWindow:true});
    tabId = tab.id;
    render(await chrome.runtime.sendMessage({type:"ensure", tabId}));
  } catch {
    render(null);
  }
}

pick.onclick = async () => {
  pick.disabled = true;
  try {
    const state = await chrome.tabs.sendMessage(tabId, {type:"togglePicker"}, {frameId:0});
    render(state);
    if (state?.active) window.close();
  } catch {
    render(null);
  }
};
init();
