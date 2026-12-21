/**
 * Abertura do app: começa igual à tela do Android (fundo verde e cruz branca
 * grande), a cruz encolhe para dentro da logo, o nome sobe e a tela some
 * sozinha em ~1,4 s. Só CSS (#abertura em globals.css):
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
          <rect className="abertura-fundo" width="32" height="32" rx="9" fill="#fff" />
          {/* Cantos arredondados como a cruz do ícone (a tela do Android mostra o ícone). */}
          <g className="abertura-cruz" fill="#0f766e">
            <rect x="13" y="8" width="6" height="16" rx="1" />
            <rect x="8" y="13" width="16" height="6" rx="1" />
          </g>
        </svg>
        <span className="abertura-nome">Klin</span>
        <span className="abertura-frase">Sua saúde, registrada</span>
      </div>
    </div>
  );
}
