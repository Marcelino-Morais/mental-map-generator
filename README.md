# Clareia — Mapas mentais

Editor de mapas mentais em português, feito para funcionar no GitHub Pages. Os arquivos são lidos no navegador e um rascunho fica no armazenamento local do dispositivo.

[Abra o Clareia no GitHub Pages](https://marcelino-morais.github.io/mental-map-generator/).

## Como usar

- **Gerar de arquivo** extrai tópicos de PDFs com texto selecionável, documentos DOCX, TXT e Markdown. O Clareia aproveita títulos e listas quando disponíveis, e seleciona trechos e termos recorrentes em textos corridos. Em PDFs, as imagens incorporadas, como fórmulas e gráficos, ficam nos tópicos relacionados. Selecione o tópico e clique em **Ampliar imagem** para ver detalhes. O processamento é local e funciona sem conta ou chave de API. PDFs digitalizados precisam passar por OCR antes da importação.
- **Criar do zero** inicia um mapa com uma ideia central. Selecione um tópico para alterar seu texto ou cor, criar ramos, mover um ramo para outro tópico ou excluir. No diagrama, use **Insert** para criar um subtópico, **Enter** para criar um tópico irmão (ou o primeiro ramo da raiz) e **F2** para editar o texto.
- **Estilo do mapa** alterna entre Radial, Cascata, Tópicos, Árvore lateral com ramos à direita e Quadros com ramos principais agrupados em colunas. Use **Tela inteira** para abrir o editor em toda a tela.
- Use o botão de painel na barra do editor para recolher ou reabrir **Editar tópico**. Ao importar uma apresentação em PDF, o Clareia agrupa os conceitos de cada slide em ramos e usa títulos, palavras-chave e dados do material para nomear os tópicos.
- Com o mouse sobre o mapa, use **Ctrl + rolagem**, **Ctrl + +** ou **Ctrl + −** para ajustar o zoom.
- Arraste um tópico para o centro de outro para torná-lo subtópico. Solte na borda para colocá-lo antes ou depois. Pressione e arraste com a rodinha do mouse para navegar pelo mapa.
- **Salvar PDF** cria uma página com o diagrama completo no tema atual e anexa o mapa editável ao arquivo. Use **Reabrir mapa** ou arraste o PDF original de volta para a página para recuperar os tópicos, a hierarquia, as cores, as imagens, o estilo e o tema salvo. Se outro programa recriar o PDF ao imprimir ou converter, o anexo pode ser removido.

Cada arquivo pode ter até 30 MB. Para geração a partir de PDFs, o limite é de 200 páginas e até 32 figuras por documento, dentro do espaço disponível no mapa. A geração considera até 220 mil caracteres por arquivo. O mapa suporta até 180 tópicos, incluindo a raiz. Para transferir o mapa entre dispositivos ou guardá-lo como cópia de segurança, mantenha o PDF exportado.

## Desenvolvimento

Com Node.js 24:

    npm ci
    npm run dev
    npm run build

O workflow do GitHub Actions publica o resultado de **npm run build** no GitHub Pages a partir da branch **main**.

## Referências de produto

- [Xmind — gerar um mapa editável a partir de documentos](https://xmind.com/user-guide/create-with-ai/web)
- [Xmind — organizar o mesmo mapa em estruturas diferentes](https://xmind.com/user-guide/structure-new/web)
- [Mapify — usar vários arquivos e exportar o mapa em PDF](https://mapify.so/ask-anything)
- [MindMeister — edição, histórico e navegação no mapa](https://support.mindmeister.com/hc/en-us/articles/360017553199-Explore-the-Map-Editor)
- [GitMind — importar arquivos e gerar mapas mentais](https://gitmind.com/document-to-mindmap)
- [MindMeister — atalhos de edição](https://support.mindmeister.com/hc/en-us/articles/360017398960-Use-Keyboard-Shortcuts)
- [Markmap — hierarquia baseada em Markdown](https://markmap.js.org/docs/introduction)
