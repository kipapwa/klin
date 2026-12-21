/**
 * Abertura animada (logo + nome) só ao ABRIR o app: uma vez por sessão do
 * navegador. Recarregar a página ou trocar de tela não repete; "reduzir
 * movimento" desliga. Roda no <head>, antes de a página aparecer, e só marca
 * <html data-intro="off">; o resto é CSS (globals.css, #abertura).
 *
 * Texto fixo (sem dado do usuário), por isso pode ir como script inline.
 */
export const INTRO_BOOT_SCRIPT = `(function(){var d=document.documentElement;try{if(sessionStorage.getItem("klin:abertura")||matchMedia("(prefers-reduced-motion: reduce)").matches){d.setAttribute("data-intro","off")}else{sessionStorage.setItem("klin:abertura","1")}}catch(e){d.setAttribute("data-intro","off")}})();`;
