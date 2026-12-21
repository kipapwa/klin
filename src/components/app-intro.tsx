/**
 * Abertura do app: fundo na cor do Klin, a logo entra com um pulinho, o nome
 * sobe e a tela some sozinha em ~1,2 s. Só CSS (#abertura em globals.css):
 * aparece já no HTML, antes do React carregar. Não bloqueia toques
 * (pointer-events: none) e não é lida por leitor de tela.
 */
export function AppIntro() {
  return (
    <div id="abertura" aria-hidden="true">
      <span className="abertura-circulo abertura-circulo-1" />
      <span className="abertura-circulo abertura-circulo-2" />
      <div className="abertura-conteudo">
        <svg className="abertura-logo" width="96" height="96" viewBox="0 0 32 32">
          <rect width="32" height="32" rx="9" fill="#fff" />
          <path className="abertura-cruz" d="M13 8h6v5h5v6h-5v5h-6v-5H8v-6h5z" fill="#0f766e" />
        </svg>
        <span className="abertura-nome">Klin</span>
        <span className="abertura-frase">Sua saúde, registrada</span>
      </div>
    </div>
  );
}
