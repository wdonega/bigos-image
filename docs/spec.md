# Spec — Gerador de imagens simples sobre ComfyUI (Qwen Image 2.1)

> Status: rascunho v0.4 · 2026-09-25
> Mudanças na v0.4: decisões do plano (§14, "Decisões tomadas (v0.4)"): imagens pequenas são ampliadas até `MIN_SIDE`; `image_1` é ajustada a múltiplo de 32 pelo backend; limite de proporção no Manual; fila persistida em Redis (BullMQ); sharp no lugar de Pillow; um `client_id` por processo; ComfyUI exposto sem login (risco aceito, §12). Resultados já descobertos em §14.
> Mudanças na v0.3: **fundo transparente** (checkbox em todas as telas) entrou no MVP (§8.2); trocar a proporção na edição passou a constar como requisito do MVP (§7).
> Mudanças da v0.1 para a v0.2: decisões de §14 aplicadas; duas telas (Gerar com referências opcionais, Editar); seletor de tamanho por proporção + resolução (§5); "manter original" virou uma opção do seletor (§7); seletor de qualidade (§8); autenticação e multiusuário saíram do MVP.
> Itens marcados com **(proposta)** são sugestões minhas, não vêm dos templates nem de decisões suas.
>
> **Termos usados na UI e nesta spec**
> - **Tamanho** = o conjunto de controles de proporção + resolução (ou Manual/Original), que resulta em largura × altura.
> - **Resolução** = o tamanho em megapixels, com rótulo (Pequeno 1 MP, Médio 2 MP, Grande 4 MP).
> - **Qualidade** = os passos de amostragem (`steps`): Normal ou Alta.
> - `resolution` (em código) = parâmetro interno do encoder do ComfyUI. **Não** tem relação com a Resolução da UI.

## 1. Objetivo

Interface web simples para que pessoas leigas gerem e editem imagens com workflows do ComfyUI, sem contato com o editor de nós. O usuário escolhe uma tela, preenche poucos campos e recebe a imagem. Modelos, sampler, cfg e nós ficam escondidos no backend.

## 2. Escopo

**Dentro (MVP)**
- Tela **Gerar**: prompt + referências opcionais (0 a 10 imagens).
- Tela **Editar**: 1 imagem + instrução.
- Seletor de tamanho por proporção e resolução, com opção **Manual** (Gerar e Editar) e **Original** (só Editar). Na Editar o usuário pode **trocar a proporção** da imagem (§7).
- Seletor de qualidade (passos de amostragem).
- Checkbox **Fundo transparente** em todas as telas (§8.2).
- Um único modelo (Qwen Image 2.1, variante int8) nos dois workflows. **Mudou na decisão 34 (§14):** Krea 2 Turbo (Normal), Flux 3 Klein (Alta e com referências) e Qwen só com Fundo transparente.
- Fila de execução com progresso.

**Fora (por enquanto)**
- Autenticação, contas e histórico por usuário (uso pessoal/rede confiável; ver §12).
- Editor de workflows ou upload de workflows pelo usuário final.
- Máscara/inpainting, LoRA, ControlNet, vídeo, upscaling.
- Escolha de modelo, sampler ou cfg pelo usuário.
- Cobrança e cotas.

## 3. Telas e workflows

| Tela | Entradas do usuário | Workflow ComfyUI |
|------|---------------------|------------------|
| **Gerar**, sem referências | prompt, tamanho, qualidade | `image_qwen_image_2_1_t2i` |
| **Gerar**, com 1 a 10 referências | prompt, referências, tamanho, qualidade | `image_qwen_image_2_1_image_edit` |
| **Editar** | 1 imagem, instrução, tamanho (padrão: Original), qualidade | `image_qwen_image_2_1_image_edit` |

> **Decisão 34 (§14):** a tabela acima é a do MVP. Hoje o backend escolhe o modelo pela quantidade de imagens, pela Qualidade e pelo Fundo transparente: sem imagens, `t2i_krea` (Normal) ou `t2i_flux` (Alta); com imagens, `edit_flux`; com Fundo transparente, os dois do Qwen abaixo.

O usuário vê só duas telas. **O backend escolhe o workflow pela quantidade de imagens**: zero referências usa o t2i; uma ou mais usa o de edição. No workflow de edição, `image_1` é o alvo/base e as demais são referências (o template aceita até 10 imagens). Na tela Gerar, o tamanho vem sempre do seletor (§5), nunca da imagem.

## 4. Campos por tela

### Gerar
- **Prompt**: obrigatório, multilinha.
- **Referências** (opcional): botão "Adicionar imagens", de 0 a 10 (configurável, `MAX_REFS`). Miniaturas com remover e reordenar. A ordem importa: a UI rotula "Imagem 1", "Imagem 2"... e no prompt elas são citadas como `<image1>`, `<image2>`. **(proposta)** Botão/atalho que insere uma menção "Imagem N" no prompt e o backend a converte em `<imageN>`, para o leigo não digitar os sinais; reordenar renumera.
- **Tamanho**: proporção + resolução (§5). Padrão **1:1 · 1 MP = 1024 × 1024**.
- **Qualidade**: §8.1.
- **Fundo transparente**: checkbox, desligado por padrão (§8.2).
- **Melhorar texto** e **Estilo**: decisão 23 (§14).
- A seed é sempre aleatória e não aparece na interface (decisão 18, §14).

### Editar
- **Imagem**: exatamente 1, obrigatória.
- **Instrução**: obrigatória (ex.: "troque o fundo por uma praia").
- **Tamanho**: proporção + resolução, com **Original** como padrão (§5 e §7).
- **Qualidade**, **Fundo transparente**, **Melhorar texto** e **Estilo**: iguais à tela Gerar.

## 5. Seletor de tamanho

Dois controles, e o resultado em pixels aparece **bloqueado** ao lado:

1. **Proporção**: `1:1`, `4:3`, `3:4`, `16:9`, `9:16`, `3:2`, `2:3`, **Manual** e, só na tela Editar, **Original**.
2. **Resolução** (rótulo + megapixels):

| Rótulo | MP nominal | Observação |
|--------|-----------:|------------|
| Pequeno | 1 MP | padrão do template; mais rápido |
| Médio | 2 MP | |
| Grande | 4 MP | 2048 × 2048 no quadrado (2K nativo) |

Comportamento:
- **Preset de proporção:** largura e altura são calculadas, exibidas e travadas (não editáveis).
- **Manual:** o seletor de resolução some e os campos largura/altura ficam abertos, com regras de §6 e o MP resultante exibido ao vivo.
- **Original** (só Editar): o seletor de resolução some e a UI mostra as dimensões detectadas da imagem e a saída estimada (§7).
- Trocar de preset para Manual pré-preenche os campos com o valor atual.

**Cálculo dos presets.** 1 MP = 1024 × 1024 = 1.048.576 px (mesma base do template).

```
P = mp * 1024 * 1024
w = sqrt(P * a / b);  h = P / w          # a:b = proporção
W = round32(w);  H = round32(h)           # múltiplos de 32, arredondando ao mais próximo
se W*H > MAX_PIXELS: usar floor32 nas duas dimensões
```

Resultado (largura × altura):

| Proporção | 1 MP (Pequeno) | 2 MP (Médio) | 4 MP (Grande) |
|-----------|---------------:|-------------:|--------------:|
| 1:1  | 1024 × 1024 | 1440 × 1440 | 2048 × 2048 |
| 4:3  | 1184 × 896  | 1664 × 1248 | 2368 × 1760 |
| 3:4  | 896 × 1184  | 1248 × 1664 | 1760 × 2368 |
| 16:9 | 1376 × 768  | 1920 × 1088 | 2720 × 1536 |
| 9:16 | 768 × 1376  | 1088 × 1920 | 1536 × 2720 |
| 3:2  | 1248 × 832  | 1760 × 1184 | 2496 × 1664 |
| 2:3  | 832 × 1248  | 1184 × 1760 | 1664 × 2496 |

Os valores reais ficam entre 0,99 e 1,01 do nominal (1 MP), entre 1,98 e 1,99 (2 MP) e entre 3,96 e 4,00 (4 MP), por causa do múltiplo de 32 (por isso 16:9 usa 1088 em vez de 1080). Fonte de verdade: o backend recalcula a partir de (proporção, resolução) e não confia no par enviado pelo front; no modo Manual valida o par recebido.

## 6. Regras de tamanho

- Inteiros, múltiplos de 32 (a UI arredonda ao mais próximo ao sair do campo).
- Pixels totais ≤ `MAX_PIXELS` (padrão 4.194.304 = 2048²).
- Lado mínimo 512 (`MIN_SIDE`).
- Proporção máxima 1:4 entre os lados (`MAX_ASPECT_RATIO`, padrão 4), para evitar tiras extremas no Manual (decidido na v0.4).
- No Manual, a UI arredonda para múltiplo de 32 ao sair do campo e avisa; o backend **rejeita** (400) qualquer par que ainda chegue fora destas regras.
- Limites configuráveis por variável de ambiente, pois dependem da VRAM.
- O limite é **em pixels totais**, então o preset 16:9 de 4 MP tem lado de 2720. As notas do template falam em suporte "até 2048" sem dizer se é por lado ou em pixels; ver §14 (a validar).

## 7. "Original" (tela Editar)

Como o template do workflow de edição resolve, sem nós extras: um `switch` (rótulo `custom_size`) escolhe o latent que alimenta o KSampler.

| Situação | `switch` | `resolution` | `width`/`height` |
|----------|----------|--------------|------------------|
| Editar, proporção **Original** | `false` (tamanho segue `image_1`) | `0` | ignorados |
| Editar, outra proporção ou Manual | `true` | `0` | calculados/informados |
| Gerar com referências | `true` | `0` | calculados/informados |

Aqui `resolution` é o parâmetro interno do encoder do ComfyUI, sem relação com a **Resolução** (MP) da UI. Com valor `0` significa, segundo o template, "sem redimensionar além de arredondar para múltiplo de 32".

Regras:
1. **Aproximado é aceitável (decidido).** Como o tamanho é ajustado a múltiplo de 32, a saída pode diferir em até 31 px por lado da imagem original. Não há reescala para o tamanho exato.
2. **Imagem de entrada grande.** Com `resolution = 0` uma foto de 12 MP rodaria em tamanho cheio e pode estourar a VRAM. O backend **redimensiona a imagem com sharp** (mantendo a proporção) para caber em `MAX_INPUT_PIXELS` antes de enviá-la ao ComfyUI, e avisa o usuário na UI. Assim `resolution` fica sempre `0` e não dependemos da unidade desse parâmetro. O mesmo limite vale para as referências.
   - **Imagem pequena (v0.4):** se o menor lado estiver abaixo de `MIN_SIDE`, o backend **amplia** a imagem (sharp, mantendo a proporção) até o menor lado chegar a `MIN_SIDE`, e a UI avisa que o resultado pode ficar menos nítido. Vale para `image_1` e referências.
   - **Múltiplo de 32 (v0.4):** depois de reduzir/ampliar, o backend ajusta `image_1` para largura e altura múltiplas de 32 (`floor32`, recorte central de no máximo 31 px por lado). Assim a saída em "Original" é exata e conhecida antes da execução, e nunca passa de `MAX_PIXELS`.
3. **Outra proporção na edição (requisito do MVP).** O usuário pode escolher qualquer proporção (ou Manual) na tela Editar. As notas do template avisam que, se o tamanho ficar longe do de `image_1`, a edição pode "deslocar". A UI avisa quando a proporção escolhida difere da original. Como o modelo trata isso na prática (recorta, estica ou desloca o conteúdo) precisa ser testado (§14).
4. **"Original" = dimensões.** O template regenera a imagem inteira (KSampler com `denoise = 1`), então isso não preserva os pixels fora da área editada. Isso exigiria máscara e composição (fora do escopo).

## 8. Qualidade e fundo transparente

### 8.1 Qualidade

Seletor de **Qualidade** com duas opções, mapeado para `steps` do KSampler:

| Opção | `steps` | Nota |
|-------|--------:|------|
| Normal (padrão) | 25 | valor do template |
| Alta | 40 **(proposta)** | as notas do template dizem que o pipeline oficial usa cerca de 40–50 com `euler` |

Os valores ficam em configuração. Fixos e invisíveis ao usuário: `cfg = 1`, `sampler = euler`, `scheduler = simple`.

**Decisão 34 (§14):** fora do Fundo transparente, Qualidade escolhe o **modelo**, não os passos: Normal = Krea 2 Turbo (8 passos), Alta = Flux 3 Klein (16 passos), ambos com os passos fixos do template. Com imagens é sempre Flux 3 Klein (a Qualidade não muda nada). `STEPS_NORMAL`/`STEPS_HIGH` valem só para o Qwen (Fundo transparente).

### 8.2 Fundo transparente

Checkbox **Fundo transparente**, desligado por padrão, presente nas telas Gerar e Editar.

Como funciona: as notas do template t2i dizem que o modelo gera imagem RGBA por instrução no próprio prompt, sem nós extras. Com o checkbox ligado, o backend embrulha o texto do usuário e envia o resultado como prompt:

```
This is an RGBA format image with transparency. <prompt do usuário>. The image has an alpha channel and a transparent background.
```

- **Formato de saída:** PNG é obrigatório para manter o canal alfa. Já é o formato fixo do `SaveImageAdvanced` (§9.2); não oferecer JPG/WebP.
- **Preview e download:** com o checkbox ligado, o preview usa fundo xadrez (senão a transparência aparece como cor sólida) e o download é o PNG original.
- **Editar:** o mesmo embrulho é aplicado em volta da instrução de edição. As notas do template de edição **não** descrevem transparência, então esse comportamento é uma suposição a validar (§14).
- **Desligado:** o prompt segue exatamente como digitado. Não há remoção de fundo por pós-processamento no MVP. **(v0.4)** O modelo sempre devolve RGBA; sem o embrulho o alfa é só ruído (valores 204–255, §14). O backend remove o canal alfa desses resultados para entregar um PNG opaco de verdade.
- O trecho embrulhador fica em inglês, mesmo com prompt em português (mistura a testar, §14).

## 9. Mapeamento com o ComfyUI

### 9.1 Formato dos workflows
Os templates estão no formato de UI e usam **subgraph** (`Text to Image (Qwen Image 2.1)` e `Image Edit (Qwen Image 2.1)`). O backend precisa do **API format** (`Save (API Format)` com *Dev mode options* ativo), que achata o subgraph, e os IDs dos nós mudam a cada edição.

Regra: o backend localiza nós por **`_meta.title`**, nunca por ID. Antes de exportar, desempacotar o subgraph e renomear os nós conforme a tabela de `workflows/README.md`: `@prompt`, `@latent_size`, `@sampler`, `@custom_size`, `@image_1` e `@save`. Um título por nó: `width` e `height` moram no mesmo nó (`@latent_size`), assim como `seed`, `steps` e `cfg` (`@sampler`); o parâmetro `resolution` fica no nó `@prompt`. O script `scripts/check-workflows.mjs` valida os JSONs exportados.

Antes de exportar, **remover o nó `ResolutionSelector`** dos dois workflows. Assim `width` e `height` viram valores simples no JSON e o backend os escreve direto (confirmar no export, §14).

### 9.2 Campos lógicos → nós

| Campo lógico | Nó (`class_type`) | Input | T2I | Edit | Valor |
|--------------|-------------------|-------|:---:|:----:|-------|
| prompt | `TextEncodeQwenImage21` | `prompt` | ✓ | ✓ | usuário (embrulhado se Fundo transparente, §8.2) |
| negative_prompt | `TextEncodeQwenImage21` | `negative_prompt` | ✓ | ✓ | `""` (ignorado com cfg = 1) |
| encoder_resolution (interno; não é a Resolução da UI) | `TextEncodeQwenImage21` | `resolution` | | ✓ | `0` |
| width / height | `EmptyLatentImage` | `width`, `height` | ✓ | ✓ (se `switch = true`) | calculados/informados |
| custom_size | `ComfySwitchNode` | `switch` | | ✓ | conforme §7 |
| seed | `KSampler` | `seed` | ✓ | ✓ | aleatória por execução |
| steps | `KSampler` | `steps` | ✓ | ✓ | conforme §8 |
| cfg | `KSampler` | `cfg` | ✓ | ✓ | `1` |
| sampler / scheduler | `KSampler` | `sampler_name`, `scheduler` | ✓ | ✓ | `euler` / `simple` |
| imagens | `LoadImage` (1 por imagem) | `image` | | ✓ | nome devolvido por `POST /upload/image` |
| saída | `SaveImageAdvanced` | — | ✓ | ✓ | PNG, 8-bit, sRGB (formato fixo; necessário para o alfa) |

No subgraph, os rótulos `sampler` e `scheduler` têm nomes internos trocados (`scheduler` → `sampler_name`, `scheduler_1` → `scheduler`). No JSON de API valem os nomes do `KSampler`.

### 9.3 Quantidade variável de imagens (1 a 10)
No workflow de edição, as imagens entram no `TextEncodeQwenImage21` como entradas opcionais `images.image_1` a `images.image_N`. Como as entradas não conectadas são opcionais, o backend **monta o grafo dinamicamente**: clona o nó `@image_1` (`LoadImage`) para cada imagem enviada e liga cada um à entrada correspondente do encoder. Alternativa, se a injeção não funcionar: um JSON exportado por quantidade de imagens.

### 9.4 Modelos (fixos)

| Tipo | Arquivo | Pasta |
|------|---------|-------|
| Diffusion | `qwen_image_2.1_int8_convrot.safetensors` | `models/diffusion_models/` |
| Text encoder | `qwen3vl_8b_int8_convrot.safetensors` (`CLIPLoader`, type `qwen_image`) | `models/text_encoders/` |
| VAE | `qwen_image_2.1_vae_bf16.safetensors` | `models/vae/` |

Decisão 34 (§14) — imagens sem Fundo transparente:

| Modelo | Arquivo | Pasta |
|--------|---------|-------|
| Krea 2 Turbo | `krea2_turbo_int8_convrot.safetensors` + `qwen3vl_4b_int8_convrot.safetensors` (type `krea2`) + `qwen_image_vae.safetensors` | `diffusion_models/`, `text_encoders/`, `vae/` |
| Flux 3 Klein | `flux3-image-klein-int8-convrot.safetensors` + `qwen3vl_4b_int8_convrot.safetensors` (type `flux3`) + `flux2-vae.safetensors` | `diffusion_models/`, `text_encoders/`, `vae/` |

Instalados pelos `install.sh` de `../comfyui-workflows` (`38-krea2-turbo`, `39-flux3-klein`); o prompt upsampler de 9B do Flux não é usado.

Fonte: Hugging Face `Comfy-Org/Qwen-Image-2.1`. O workflow de edição também usa `QwenImage21Cache` (`device=auto`, `dtype=default`), mantidos nos valores do template. Os workflows usam nós novos (`TextEncodeQwenImage21`, `QwenImage21Cache`, `SaveImageAdvanced`, `ComfySwitchNode`); as notas dos templates pedem ComfyUI atualizado, e versões estáveis/Desktop podem não ter nós de nightly.

## 10. Contrato do backend **(proposta)**

```json
POST /api/jobs
{
  "screen": "generate",                       // ou "edit"
  "prompt": "…",
  "images": ["<upload_id>", "…"],             // generate: 0..10 · edit: exatamente 1
  "size": { "ratio": "16:9", "megapixels": 2 },        // Resolução: 1 | 2 | 4 MP
  //     ou { "ratio": "manual", "width": 1280, "height": 720 }
  //     ou { "ratio": "original" }                     // só em "edit"
  "quality": "normal",                        // ou "high" (Qualidade = passos)
  "transparent_background": false,
  "style": "watercolor"                       // ou null (decisão 23)
  // sem "seed": o backend sorteia uma por execução; um "seed" enviado é ignorado (decisão 18)
}
```

`POST /api/enhance` `{ "prompt": "…", "locale": "pt-BR" }` → `{ "text": "…" }` (decisão 23).

Uploads são enviados antes por `POST /api/uploads` (retorna `upload_id`). O backend valida, calcula o tamanho, escolhe o workflow (§3), preenche os nós (§9) e devolve `job_id` para acompanhamento.

## 11. Fluxo de execução

1. Validar entrada (campos obrigatórios, tipo/tamanho dos arquivos, regras de §6, tela × proporção `original`).
2. Reduzir imagens acima de `MAX_INPUT_PIXELS` (§7.2) e enviar cada uma ao ComfyUI com `POST /upload/image`.
3. Escolher o workflow, calcular width/height, montar o grafo (§9), embrulhar o prompt se Fundo transparente (§8.2) e gerar a seed.
4. `POST /prompt` com o `client_id` do processo do backend (um só, v0.4; o navegador nunca fala com o ComfyUI) e guardar o `prompt_id`.
5. Acompanhar progresso e posição na fila por WebSocket (`/ws?clientId=...`).
6. Ao terminar, ler `/history/{prompt_id}` e baixar o resultado por `/view`.
7. Entregar a imagem à UI e limpar arquivos temporários conforme a retenção configurada.

## 12. Requisitos não funcionais

- **Segurança:** o ComfyUI não tem autenticação e permite instalar custom nodes, então **não expor a porta do ComfyUI**; só o backend fala com ele. Sem login no MVP, o app deve rodar em rede confiável; expor à internet exige proxy reverso com autenticação antes.
- **Segurança, estado real (v0.4):** o ComfyUI de produção (`https://comfy.bigode.ai`) responde sem login. Decisão do dono: manter sem login por enquanto. Risco aceito: qualquer pessoa com a URL pode enfileirar execuções na GPU e, se o ComfyUI-Manager estiver instalado, instalar custom nodes.
- **Fila:** uma geração por vez por GPU. O backend controla a fila, mostra estado/progresso (e posição, se houver outras execuções) e permite cancelar. A fila e o estado dos jobs ficam em **Redis** (BullMQ, worker com concorrência 1), para sobreviver a reinícios do backend (v0.4). Redis roda via `docker-compose.yml`.
- **Uploads:** PNG/JPG/WebP; limite de bytes e de dimensão configuráveis.
- **Erros amigáveis:** mensagens em português para falhas comuns (imagem inválida, tamanho fora do limite, ComfyUI indisponível, fila ocupada).
- **Versionamento:** cada workflow (JSON de API + arquivo de mapeamento) versionado junto, para que mudar um nó não quebre o backend silenciosamente.
- **Configuração:** `MAX_REFS` (10), `MAX_PIXELS` (4.194.304), `MAX_INPUT_PIXELS`, `MAX_REFS_TOTAL_PIXELS` (v0.4), passos por qualidade, retenção de arquivos.

## 13. Critérios de aceite

- **Gerar, sem referências, sem mexer em nada:** gera PNG 1024 × 1024 (1:1 · 1 MP) pelo workflow t2i.
- **Presets:** cada combinação da tabela de §5 gera exatamente as dimensões da tabela, e os campos aparecem bloqueados.
- **Manual:** os campos abrem; valores fora da regra de §6 são ajustados com aviso ou rejeitados; uma imagem 1280 × 736 é gerada com essas dimensões.
- **Gerar, com referências:** ao adicionar a 1ª imagem o backend passa a usar o workflow de edição; o prompt pode citar `<image1>` e `<image2>`; a ordem das imagens é respeitada; aceita 10 imagens e rejeita a 11ª.
- **Editar, Original (padrão):** nenhum seletor de resolução aparece; a saída tem as dimensões da entrada arredondadas para múltiplo de 32 (diferença ≤ 31 px por lado).
- **Editar, outra proporção ou Manual:** o backend envia `switch = true` com os valores calculados; a UI avisa quando a proporção difere da original.
- **Editar, imagem acima do limite:** a execução não estoura VRAM; a imagem é reduzida e o usuário é avisado.
- **Qualidade:** "Alta" executa com mais passos que "Normal" e demora mais.
- **Fundo transparente (Gerar e Editar):** com o checkbox ligado, o PNG resultante tem canal alfa e **pelo menos 5% dos pixels com alfa menor que 16** (verificável por script; v0.4: "alfa < 255" não basta, porque imagens opacas do modelo também têm alfa ruidoso), e o preview mostra fundo xadrez. Desligado, o prompt chega ao ComfyUI sem alteração e o PNG entregue não tem canal alfa.
- **Geral:** duas execuções idênticas sem seed fixa geram resultados diferentes; com a GPU ocupada, o usuário vê o estado de espera.
- **Efeitos de vídeo (decisão 31):** um MP4/MOV é aceito e o app mostra duração e tamanho; vídeo maior que `EFFECT_MAX_SECONDS` é aceito com aviso e só o começo é usado; arquivo que não é vídeo é recusado (`invalid_video`); efeitos com foto exigem a foto (`effect_needs_photo`) e o consentimento (`consent_required`); cada efeito devolve um MP4 H.264 com áudio de no máximo `EFFECT_MAX_SECONDS`; a tela não rola de lado em 360, 390 e 412 px.
- **Restaurar (decisão 32):** uma captura MPEG-2 de DVD sobe em stream, é medida (bordas, entrelaçamento, pixel 8:9) e a cópia leve fica pronta; as prévias de 1 quadro saem com a original e as 7 cores; um trecho além do fim é recusado (`section_invalid`) e um maior que o limite do modo também (`section_too_long`); "Só limpar" devolve um MP4 H.264 em pixel quadrado com áudio do tamanho do trecho; "Limpar + nitidez" devolve 720p com o número exato de quadros; a estimativa muda de cor a partir de `RESTORE_WARN_MINUTES`.

## 14. Decisões e pontos em aberto

**Decisões tomadas (v0.2)**
1. Geração com referências e edição usam o mesmo workflow (o de edição); geração sem referências usa o t2i.
2. Até 10 referências; a tela Gerar é única, com referências opcionais (como nos clientes de IA comuns).
3. Dimensão aproximada é aceitável em "Original"; sem reescala para o tamanho exato.
4. Seletor de qualidade (passos) exposto ao usuário.
5. Sem autenticação nem histórico por usuário no MVP.
6. Tamanho definido por proporção + resolução (rótulo + MP), com **Manual** (campos abertos) e **Original** (só edição).
7. Entram no MVP: checkbox de **Fundo transparente** em todas as telas e a **troca de proporção na Editar**.

**Decisões tomadas (v0.4, revisão do plano)**
8. Imagem de entrada pequena: ampliada até o menor lado = `MIN_SIDE`, com aviso (§7.2).
9. `image_1` ajustada pelo backend a múltiplo de 32 (`floor32`, recorte central) antes do envio; "Original" mostra a saída exata (§7.2).
10. Manual: proporção máxima 1:4 (`MAX_ASPECT_RATIO`); a UI arredonda com aviso e o backend rejeita o inválido (§6).
11. Fila e estado dos jobs em Redis (BullMQ), Redis via `docker-compose.yml`, `REDIS_URL` na configuração (§12).
12. Redimensionamento com **sharp** (a v0.3 dizia Pillow; a stack é Node).
13. Um único `client_id` por processo do backend (§11).
14. A função pura de tamanho (§5/§6) e o teste da tabela entram no Marco 1 (o backend precisa dela); o Marco 2 fica com a tela.
15. ComfyUI em `https://comfy.bigode.ai`, **sem login** por decisão do dono (risco em §12).
16. Menções a imagens: a UI insere `[Imagem N]` no texto (botão @ em cada miniatura) e renumera ao reordenar/remover; o backend converte `[Imagem N]` → `<imageN>` só quando há imagens. `<imageN>` digitado também funciona.
17. Limite total de pixels das imagens de um pedido (`MAX_REFS_TOTAL_PIXELS`), ver resultados do Marco 3.
18. **Avançado removido** (a pedido do dono, após o MVP): a seed não aparece mais na interface nem no contrato da API; é sempre aleatória. Quem precisar reproduzir um resultado para depuração usa `scripts/spikes/m1.ts`, que fixa a seed.
19. **Mobile e PWA** (após o MVP): layout validado em 360, 390 e 412 px (sem rolagem horizontal; alvos de toque ≥ 40 px no celular; campos com fonte de 16 px; painel do resultado entra na tela ao gerar). PWA instalável: `manifest` (abre em `/gerar`, `standalone`, tema `#ffc87c`), ícones e favicon gerados de `docs/icons/icon_warm.png` (`pnpm icons`, com versão *maskable*), e um service worker mínimo (`public/sw.js`) que só guarda a página "sem conexão": nada da API nem dos assets do Next é cacheado. Instalar exige HTTPS (ou `localhost`).
20. **Código em inglês e i18n** (após o MVP): rotas `/generate` e `/edit` (as antigas `/gerar` e `/editar` redirecionam com 308); todo o código e comentários em inglês. Textos da interface em `src/i18n/messages/{en,pt-BR}.ts`, chaves em inglês, pt-BR padrão, EN quando o navegador pede ou pelo seletor PT | EN (cookie `locale`). A API devolve só códigos + parâmetros (`errors.*`, `details.*`, `warnings.*`); o front traduz. Menções aceitam `[Imagem N]` e `[Image N]`.
21. **Ícones e telas de abertura** (após o MVP): `pnpm icons` gera, a partir de `docs/icons/icon_warm.png` e `docs/icons/logo.png`, o `favicon.ico` (16/32/48), favicons PNG, 10 ícones Android (48–512), 2 *maskable* (192/512), 4 `apple-touch-icon` (120/152/167/180) e 19 telas de abertura do iOS (retrato, iPhone SE 1 até iPhone 16 Pro Max e iPads), cada uma com a media query exata do aparelho. Lista única em `src/lib/pwa-assets.ts`, conferida por teste.
22. **Configurações, tema e idiomas** (após o MVP): engrenagem no cabeçalho com Tema (Claro/Escuro; **escuro é o padrão**) e Idioma com bandeiras. Idiomas: pt-BR, en-US, es-MX e zh-CN (chinês simplificado). Escolha automática pelo navegador, na ordem de preferência dele, por idioma: todo `pt-*` → pt-BR, `es-*` → es-MX, `en-*` → en-US, `zh-*` (inclusive zh-TW/zh-HK) → zh-CN; idioma não suportado → en-US. Preferências salvas em cookies no navegador (`locale`, `theme`, 1 ano) para o servidor já renderizar certo, sem piscar. Traduções es-MX e zh-CN feitas por IA: vale revisão de um falante nativo.
23. **Melhorar texto e Estilo** (após o MVP; mockups aprovados em 2026-09-25, opção A + "Campo Estilo"):
    - **Estilo:** campo "Estilo → Nenhum + [Escolher estilo]"; escolhido, "Estilo → nome + [Trocar] + [✕]". Escolher abre a lista completa (busca, categorias, miniaturas). 51 estilos em 10 categorias, baseados no `comfyui-llm-prompt-enhancer` (pinkpixel-dev), nomes com marca mantidos ("Estilo Ghibli", "Castelo animado"). Cada estilo tem uma frase fixa em inglês (`src/lib/styles.ts`), aplicada pela etapa final (decisão 24). Miniaturas em `public/styles/` geradas pelo próprio app com `pnpm styles:thumbs`: o ícone (`docs/icons/icon_warm.png`) redesenhado em cada estilo pela tela Editar, pelo mesmo fluxo do usuário (quadrado e com fundo, melhor que o `logo.png` recortado e transparente).
    - **Melhorar texto** (simplificado em 2026-09-25, a pedido do dono: o cartão de sugestão com Usar/Descartar e "Voltar ao meu texto" era complicado e não deixava melhorar de novo): botão sempre disponível abaixo do texto; um LLM (LiteLLM, API compatível com OpenAI, modelo `prompt-enhancer`, `LLM_URL`/`LLM_API_KEY`/`LLM_MODEL`) reescreve a ideia com mais detalhes, **no idioma do usuário**, direto no campo (até 40 palavras). Aparece "Texto melhorado · Desfazer" (volta 1 passo); digitar esconde o Desfazer. Dá para melhorar de novo o texto já melhorado. A tradução para inglês acontece só na etapa final (decisão 24), então o que está na tela é o que vai. Sem `LLM_URL` o botão não aparece.
    - **Limites do modelo** (ajustados no LiteLLM em 2026-09-25; contexto real de 8K): `max_input_tokens` 4096, `max_output_tokens` 1024, `max_tokens` 800, `presence_penalty` 0.3 (1.5 punia repetir as menções). No app: `LLM_MAX_OUTPUT_TOKENS` (800) e `LLM_MAX_INPUT_CHARS` (4000, o mesmo limite do texto); textos maiores pulam o LLM.
    - **Menções e formato:** o texto vai com as menções como o usuário as vê (`[Imagem 1]`, `[Image 1]`, `[Imagen 1]`, `[图片 1]`), que o modelo preserva melhor que `<image1>`, e a instrução **lista as menções exatas** que precisam aparecer. A resposta é **texto puro** (com JSON o modelo errava as aspas, ex. `{"text: "…`); JSON ainda é aceito se vier. Colchetes perdidos são repostos. Validação: mesmas imagens mencionadas, nenhuma inventada; até 3 tentativas, depois `enhance_failed`. Erro de rede/HTTP → `enhance_unavailable`. Medido: 7/10 com JSON e só "copie as menções"; 10/10 com texto puro, lista explícita e novas tentativas (2,4–4,9 s).
    - **Descoberta (2026-09-25, miniaturas):** com a frase do estilo **no fim** do prompt, o modelo quase não muda o visual quando há uma imagem de referência forte: ~1/3 dos estilos saíram quase iguais ao ícone. Uma instrução que **começa** pelo estilo, no formato "Turn <image1> into <estilo>", funciona bem melhor (ukiyo-e continua fraco em todos os formatos testados). Isso levou à decisão 24.
24. **Etapa final de prompt em toda geração** (pedido do dono, 2026-09-25): independente das escolhas, o worker passa o texto pelo LLM `prompt-enhancer` antes de montar o grafo:
    - traduz para inglês **fielmente** (sem acrescentar nem tirar detalhes; o "Melhorar texto" continua sendo a opção de detalhar);
    - mantém as referências como `<imageN>` (valida: nenhuma perdida, nenhuma inventada; `image1` sem sinais é corrigido);
    - com estilo, começa pelo estilo: com imagens (inclusive na tela Editar sem menção escrita), "Turn <image1> into <estilo>…"; sem imagens, "A <estilo> of…". Valida que uma palavra-chave do estilo aparece **nos primeiros 100 caracteres** (no fim ele quase não muda a imagem) e que nenhuma referência passa do número de imagens do job.
    - instruções de edição continuam instruções ("troque o fundo por uma praia" → "Replace the background with a beach").
    - Parte do texto que está na tela (inclusive se ele veio do "Melhorar texto").
    - Roda na fase "Preparando o gerador…" (~1–2 s). O prompt final fica salvo no job, para uma nova tentativa mandar o mesmo texto.
    - **Sem LLM, texto acima de `LLM_MAX_INPUT_CHARS`, LLM fora ou resposta inválida (após 1 nova tentativa):** a geração segue com o caminho antigo (menções convertidas e frase do estilo no fim) e registra no log.
    - Depois dela vem o fundo transparente (§8.2), igual a antes.
25. **Máquina do ComfyUI com Wake-on-LAN** (2026-09-25): a máquina fica desligada e liga com a primeira requisição ao endpoint, levando ~10 s para responder. Antes, a checagem de saúde desistia em 5 s e o aviso "gerador fora do ar" aparecia mesmo com ele funcionando. Medido também: durante uma geração pesada, `/system_stats` levou até ~4,8 s, no limite dos 5 s.
    - `COMFY_WAKE_SECONDS` (padrão 30): `/api/health` e o worker (antes de cada job) tentam `/system_stats` a cada 2 s, com até 10 s por tentativa, até esse limite.
    - Na tela, se a checagem demora mais de 1 s, aparece "Conectando ao gerador de imagens… pode levar até 30 segundos"; o erro só aparece depois do limite.
26. **Visual "Ateliê noturno"** (mockup A aprovado em 2026-09-25): tema escuro padrão com fundo quente `#120F0D` e destaque damasco `#FFB870` (do fundo do ícone); tema claro creme `#FBF6EE` com destaque caramelo `#A65A17` (contraste de texto). Títulos em Bricolage Grotesque, resto em Geist. Ícones de ação para Gerar (imagem + brilho) e Editar (imagem + lápis); o gato siamês aparece só nos estados do painel de resultado: dormindo (vazio/cancelado), abrindo um olho (conectando), de olho na barra com o rabo balançando (gerando; as pupilas seguem o % real), orelhas baixas (erro, com "Tentar de novo"). O resultado entra com fade de 300 ms depois de carregar. Com movimento reduzido, rabo, piscada e "zzz" param. Ícones em `src/components/icons.tsx`.
27. **Docker** (2026-09-25): `Dockerfile` multi-stage (`node:24-slim`, Next standalone com `NEXT_OUTPUT=standalone`, usuário não-root, ~420 MB), com `workflows/api` copiado para a imagem. `docker-compose-dev.yml` gera a imagem `ghcr.io/wdonega/bigos-image:latest` (e sobe o Redis usado pelo `pnpm dev`); `docker-compose.yml` roda a imagem gerada + Redis. Só `COMFY_URL` é obrigatória; `LLM_URL`/`LLM_API_KEY` opcionais; os limites viraram padrões em `config.ts`. Volumes `storage` (resultados/uploads) e `redis-data`. O healthcheck usa `/manifest.webmanifest` e **não** `/api/health`, que acordaria a máquina do ComfyUI a cada checagem. Verificado contra o container: `pnpm smoke`, `pnpm acceptance` 10/10, "Melhorar texto", miniaturas e resultado sobrevivendo a um restart. Publicação: GitHub Actions (`.github/workflows/docker.yml`) gera linux/amd64 e linux/arm64 (ARM por emulação QEMU) e publica no GHCR com `1.0.N`, `revN` e `latest` (N = número de commits até ali, contado com `git rev-list --count`; pedidos do dono em 2026-09-27: `revN` no lugar do hash e versão `1.0.N`), e cria a GitHub Release `v1.0.N` (tag git + notas automáticas com o `docker pull`); o prefixo `1.0` é a variável `VERSION_PREFIX` do workflow; mudanças só de documentação (`**.md`, `docs/**`) não disparam.
28. **Vídeo (MiniMax H3)** (2026-09-27, a pedido do dono): terceira tela, `/video`, no formato da tela Gerar: texto + Melhorar texto (versão "vídeo": ação, câmera, som), referências (até 9, citáveis como `[Imagem N]`), estilo, proporção (16:9, 9:16, 1:1, 4:3, 3:4), duração (5, 8, 10, 15 s) e Qualidade. Sem linha do tempo: o dono avaliou o nó `MiniMaxH3DirectorCS` (ComfyUI-MiniMaxH3-Director) e preferiu um editor simplificado.
    - **Grafos** (substituídos em 2026-11-04 pela decisão 35): `workflows/api/video_fl2va_api.json` (sem referências, `MiniMaxH3ImageToVideo`) e `video_ref2va_api.json` (com referências, `MiniMaxH3ReferenceToVideo`, `ref_images.ref_image_N`, máx. 9), derivados do `video_api.json` do dono trocando o Director pelos nós nativos do ComfyUI e acrescentando `MiniMaxH3SigmaShift` (12/3, que o Director aplicava sozinho). O resto é o do dono: LoRA TaoMate de 3 passos, `res_multistep`, sigmas manuais, patches de atenção, decode de vídeo e áudio, `VHS_VideoCombine` (mp4 h264 + AAC, sai em `gifs` no `/history`). Títulos: `@video`, `@seed`, `@image_1`, `@save`. O `video_api.json` original fica só como referência.
    - **Duração → quadros:** H3 usa 17k+5 quadros a 24 fps: 5 s → 124, 8 s → 192, 10 s → 243, 15 s → 362 (faixa treinada).
    - **Qualidade = nitidez** (os passos são fixos pelo grafo): Normal ≈ 720p (`VIDEO_PIXELS_NORMAL`, 921 600 px), Alta ≈ 1080p (`VIDEO_PIXELS_HIGH`, 2 073 600 px), múltiplos de 32.
    - **Etapa final (vídeo):** o LLM devolve 3 linhas rotuladas (DESCRIPTION / SOUND / MUSIC; JSON quebrava no modelo pequeno): descrição fiel em inglês com `<imageN>` e o estilo no começo, os sons da cena (ou N/A se o usuário pediu silêncio) e música só se pedida. O backend monta o prompt no formato do guia da MiniMax (o mesmo do Director): `subject_definitions` (`<Subject N>` ↔ `<Picture N>`), `summary` com `[reference generation]`, `detailed_description`, `overall_soundscape` (omitido se vazio) e `non_diegetic_music` (`N/A` sem música). Sem LLM: o texto como veio, estilo no fim, som por conta do modelo.
    - **Entrega:** `GET /api/jobs/:id/video` com Range (206), porque o Safari/iOS só toca `<video>` assim e o índice do mp4 do VHS fica no fim do arquivo. Tempo limite próprio: `VIDEO_JOB_TIMEOUT_MINUTES` (40).
    - **Medido (RTX 5060 Ti 16 GB, spike `scripts/spikes/m5-video.ts`):** 5 s a 720p ≈ 114 s; com 1 referência ≈ 121 s (inclui trocar FL2VA → Ref2VA); 10 s a 720p ≈ 260 s; 5 s a 1080p ≈ 330 s (~3× o 720p; VRAM quase cheia, mas cabe). MP4 de 2–8 MB. Não medido: 15 s a 1080p (o limite de 40 min cobre a estimativa de ~16 min).
29. **Gerar e Editar viram uma aba só, "Imagem"** (2026-09-27, a pedido do dono): o menu passa a ter **Imagem** (`/image`) e **Vídeo** (`/video`). A tela Imagem é a antiga Gerar, sem mudanças, exceto que **com pelo menos uma imagem de referência a proporção "Original" aparece** (o tamanho segue a Imagem 1, §7); ela nunca é escolhida sozinha — o usuário precisa selecionar — e, se todas as referências forem removidas com Original selecionada, volta ao padrão 1:1. O backend aceita `size: {ratio: "original"}` em `screen: "generate"` com ≥ 1 imagem (sem imagem: `original_needs_image`); `screen: "edit"` continua na API (usado pelos critérios de aceite). `/generate`, `/edit`, `/gerar` e `/editar` redirecionam (308) para `/image`; o `id` do PWA continua `/generate` para não virar outro app nos aparelhos que já instalaram. Saíram a tela Editar, o campo de imagem única e o aviso de "proporção diferente da original".
30. **Música (MiniMax Music 3)** (2026-09-27, a pedido do dono): quarta aba, `/music`, no formato das outras: descrição da música (qualquer idioma) + Melhorar texto (versão "música": gênero, clima, andamento, instrumentos, voz), **letra** ("Com letra" — digitada ou escrita pelo botão "Criar letra pra mim", no idioma do usuário, com seções `[Verse]`/`[Chorus]`…, revisável e com Desfazer — ou "Instrumental"), **gênero** opcional (15 chips: pop, rock, samba, MPB, bossa nova, sertanejo, forró, funk, eletrônica, hip-hop, lo-fi, reggae, jazz, clássica, infantil) e **duração** (30 s, 1, 2, 3 min; o modelo pode terminar antes).
    - **Grafo:** `workflows/api/audio_minimax_music_3.json` (export do dono, mantido com esse nome; o carregador tem um mapa de nomes), com títulos `@music` (`MiniMaxMusic3TextEncode`: `caption`, `lyrics`, `max_duration`), `@seed` (`SeedNode`, alimenta o encoder e o KSampler) e `@save` (`SaveAudioAdvanced`, MP3 V0, sai em `audio` no `/history`). KSampler 30 passos, cfg 1.7; decode em blocos. Tudo do dono, sem mudanças.
    - **Etapa final (música):** o LLM devolve 3 linhas (GLOBAL / VOCALS / ARRANGEMENT) que viram o `caption` no formato do workflow (`Global Metadata:`, `Vocal Details:`, `Arrangement:`), em inglês, com o gênero no começo e sem `Vocal Details` se instrumental. **A letra nunca é traduzida**: é cantada como escrita; se não tiver nenhuma tag de seção, ganha `[Verse]` na frente. Instrumental (ou letra vazia) envia `[Instrumental]` (o spike gerou com `""` e com `[Instrumental]`; a escolha não foi conferida de ouvido).
    - **Entrega:** `GET /api/jobs/:id/audio` com Range (mesmo código do vídeo, `media-response.ts`); a duração real do MP3 é lida dos quadros (`mp3Duration`, sem ffmpeg) e mostrada ("0:30 · MP3"). Tempo limite `MUSIC_JOB_TIMEOUT_MINUTES` (20).
    - **Medido (RTX 5060 Ti 16 GB, `scripts/spikes/m6-music.ts`):** ~2,2× a duração (60 s → 132 s; 30 s → 64 s); a música sai na duração pedida (60,1 s), ou antes quando a letra é curta (20,7 s de 30 s). Não verificado de ouvido: qualidade do canto em português e se o instrumental ficou sem voz.
    - O painel de resultado passa a ficar fixo no topo (desktop) enquanto o formulário rola, útil com letras longas.
31. **Efeitos de vídeo** (2026-10-25, a pedido do dono): quinta aba, `/effects`, com 4 efeitos sobre um vídeo enviado, vindos dos workflows testados em `../comfyui-workflows` (modelos já instalados no ComfyUI): **Remover pessoas** (#60 LTX 2.3 Clean Plate), **Trocar rosto** (#17 LTX 2.3 head swap), **Animar personagem** (#15 Wan Animate 2) e **Trocar personagem** (#14 MiniMax H3 Character Swap). Bernini (estilo) e Foley ficaram de fora (lentos demais).
    - **Entrada:** vídeo MP4/MOV (`MAX_VIDEO_UPLOAD_MB`, 100) + foto quando o efeito pede (rosto ou personagem) + um texto curto opcional ("o que remover", "o que o personagem faz", "quem trocar"). Só os primeiros `EFFECT_MAX_SECONDS` (5, escolha do dono) são usados; vídeo maior é aceito com aviso `video_trimmed`, e o corte acontece **no grafo** (`Video Slice` nativo, `@duration` do face swap, `duration_seconds` do H3 Relay). Mínimo 1 s. Efeitos que põem a identidade de alguém no vídeo (trocar rosto, animar, trocar personagem) exigem `consent: true` (a licença do H3 proíbe personificar sem consentimento; LGPD/direito de imagem).
    - **Sem ffmpeg** (a imagem Docker continua sem ele): duração, tamanho, rotação e faixa de áudio vêm do cabeçalho ISO-BMFF (`src/lib/mp4.ts`, `moov/mvhd/tkhd/hdlr`); o arquivo vai ao ComfyUI como recebido (o `/upload/image` aceita vídeo; o `LoadVideo` lista e decodifica). O **primeiro frame** é capturado pelo navegador e enviado junto (`frame`), para a etapa de visão.
    - **Etapa final com visão (escolha do dono, opção 1b):** o LLM do "Melhorar texto" aceita imagem (`qwen3.8-flash-next`, `input_modalities: text, image`). O worker manda o primeiro frame (e a foto) como `image_url` e recebe, em linhas rotuladas, o que cada modelo precisa em inglês: cena vazia + o que remover (Clean Plate: o prompt descreve a **cena vazia**), cena completa com a pessoa nova (head swap: "o que não estiver no prompt pode sumir"), aparência + ação (Wan Animate), sujeito para o detector SAM (Character Swap, só entende inglês). Sem LLM, sem frame ou com resposta ruim: textos genéricos (`fallbackEffectText`).
    - **Grafos** `workflows/api/fx_*.json`, derivados dos `workflow.api.json` do repositório de workflows (títulos `@…`, saídas de comparação removidas, `Video Slice` inserido, nós órfãos podados; ver `workflows/README.md`).
    - **Descobertas do spike (`scripts/spikes/effects.ts`, RTX 5060 Ti 16 GB, vídeo de 5,2 s 1280×736 com áudio):**
        - Clean Plate: **262 s**, saída 928×544, 4,7 s (frames 8k+1), boxeador removido com ringue, neon e grade intactos. Face Swap: saída 1280×736, 5,0 s, cabeça trocada mantendo corpo e cena. Wan Animate: saída **sempre 81 frames (3,4 s)** — o 2º trecho do template não chega a nenhuma saída, nunca rodava —, no tamanho fixo do template (482×854 retrato); o app passa a seguir a orientação do vídeo com o mesmo número de pixels (`@size`). Character Swap: ver E3.
        - O `SaveVideo` nativo devolve o arquivo em `outputs[id].images[0]` com `animated: [true]` e `metadata` (largura, altura, duração, fps, frames); o app lê os dois formatos (`outputVideo`).
        - **Quedas de rede no polling:** durante os spikes, `/history` falhou com `fetch failed` várias vezes enquanto o ComfyUI seguia rodando o prompt; antes, uma falha derrubava o job. Agora o `runPrompt` tolera falhas `unavailable` seguidas por até `COMFY_WAKE_SECONDS` (`outageMs`).
        - **LLM novo raciocina antes de responder** (`reasoning_content`): com `LLM_MAX_OUTPUT_TOKENS=800` a etapa de visão e o "Criar letra" (que já estava quebrado desde a troca de endereço) acabavam o orçamento pensando e voltavam sem resposta. Nova opção `LLM_DISABLE_THINKING=true` manda `chat_template_kwargs.enable_thinking=false` (llama.cpp): todos os usos do LLM voltaram a funcionar e ficaram 3–10× mais rápidos (visão: 3 s; letra: 5 s). Padrão `false`, porque APIs OpenAI/LiteLLM recusam o campo.
        - Character Swap: **1076 s (~18 min) para 5 s**, saída 1280×736 com a pessoa inteira trocada (roupa da referência, luvas e cena mantidas). Cabe no `EFFECT_JOB_TIMEOUT_MINUTES` (40).
        - Ponta a ponta pelo app: Remover pessoas (smoke, job retomado pelo `promptId` depois de reiniciar o servidor) e Trocar rosto (pela tela, com a cena descrita pela visão a partir do 1º frame) saíram como MP4 H.264 com áudio. Animar e Trocar personagem foram verificados só no spike (mesmo código de upload/saída).
    - **Tela `/effects`:** 4 cartões (nome, o que faz, tempo estimado para 5 s: 5, 8, 8 e 18 min), vídeo com prévia e info "5,2 s · 1280×736", foto (rosto/personagem, com dica de enquadramento), um texto opcional por efeito e a caixa de consentimento. Sem "Melhorar texto": a etapa de visão já escreve o prompt. O primeiro frame é capturado num `<canvas>` (até 1280 px); se o navegador não decodifica o vídeo (ex.: HEVC no Chrome do Windows), o envio segue sem frame e a etapa usa os textos genéricos.
    - **Menu no celular:** com 4 abas os nomes não cabem em 360 px; abaixo de `sm` (640 px) o menu mostra só os ícones (com `aria-label`/`title`), e o título da página diz onde se está. *(Decisão tomada sem o dono; revisar.)*
    - **Vídeo real de celular (2026-10-25, enviado pelo dono):** MP4 HEVC (`hvc1`), gravado em pé (rotação 90° → 1080×1920), 7,9 s, índice no fim do arquivo. O cabeçalho foi lido certo, o Chrome (macOS) decodificou e capturou o 1º frame, o upload avisou o corte, a visão descreveu a rua vazia, e o Remover pessoas devolveu 544×960 (em pé), 4,9 s, H.264 com áudio, sem nenhuma pessoa e com casas, moto e calçada preservadas.
    - **Não verificado:** vídeo sem áudio no Clean Plate (o workflow original pede trilha de áudio), frame rate variável de outros aparelhos, HEVC no Chrome do Windows (sem decodificador o envio segue sem frame) e a qualidade do movimento do Wan Animate além do 1º frame.
    - **Trecho escolhido (2026-10-25, a pedido do dono, depois da aba Restaurar):** os efeitos passam a usar o mesmo envio e editor de corte da Restaurar (upload em stream, cópia leve, régua com duas alças, estimativa colorida). O trecho começa com `EFFECT_DEFAULT_SECONDS` (5) e vai até `EFFECT_MAX_SECONDS` (10), cada efeito podendo permitir menos (`EFFECTS[id].maxSeconds`). Substitui o "primeiros 5 s" e o upload multipart com frame capturado no navegador.
    - **Recorte no servidor:** o worker corta o trecho com ffmpeg (`cutSection`: H.264, taxa constante, rotação aplicada, faixa de áudio sempre presente, com silêncio quando a fonte não tem) e tira o frame do **início do trecho** para a etapa de visão. Isso resolve o vídeo de celular HEVC/VFR/girado (convertido antes do ComfyUI) e o vídeo sem áudio no Clean Plate. Os grafos recebem só a duração; o Wan Animate gera `animateFrames(segundos, fps)` quadros (4n+1) e liga as janelas de contexto do template (`@windows`, `ContextWindowsManual`) acima dos 81 quadros originais.
    - **Medido com 10 s (RTX 5060 Ti 16 GB, `scripts/spikes/effects.ts <efeito> 10`, vídeo de 10,3 s com uma pessoa):** os 4 efeitos funcionam sem estourar a VRAM. Remover pessoas 619 s (~62 s de GPU por segundo de vídeo; saída 9,7 s, quadros 8k+1); Trocar rosto 1514 s (~151 s/s); Animar personagem **3287 s** (~329 s/s com as janelas de contexto; até 81 quadros, ~124 s/s), personagem consistente entre as janelas; Trocar personagem 2327 s (~233 s/s, duas janelas do H3 Relay). Esses fatores alimentam a estimativa colorida (`effectEstimateSeconds`); o máximo por efeito ficou em 10 s para todos.
    - **ffprobe e rotação:** o `parseProbe` aplica a rotação do `side_data_list` (celular em pé aparece 1080×1920, não 1920×1080).
32. **Restaurar vídeos antigos** (2026-10-25, a pedido do dono): sexta aba, `/restore`, com o `restore_vhs.py` de `comfyui-workflows/usecases/vhs-upscale` levado para o app: limpeza com ffmpeg (bordas, deblock, `nlmeans`, cor, pixel quadrado; áudio com passa-altas, `afftdn`, `loudnorm`) e, opcionalmente, upscale 720p com SeedVR2 3B no ComfyUI em blocos, juntado de volta com o áudio limpo. Decisões do dono: aba nova (não um cartão em Efeitos), **ffmpeg no servidor** (não ffmpeg.wasm no navegador) e **corte escolhido numa régua** em vez de "os primeiros N segundos".
    - **ffmpeg no servidor:** a imagem Docker ganha o build estático `mwader/static-ffmpeg:7.1.1` (ffmpeg/ffprobe 7.1, amd64 + arm64, ~200 MB; imagem final 732 MB descompactada). O pacote do Debian 12 (base do `node:24-slim`) é o 5.1 e somaria 385 MB. Em desenvolvimento, o do `PATH` (`brew install ffmpeg`); `FFMPEG_PATH`/`FFPROBE_PATH` sobrescrevem. O ffmpeg.wasm foi descartado: o servidor precisa do ffmpeg para limpar o vídeo inteiro de qualquer jeito (`nlmeans` no navegador seria lentíssimo, inviável no celular), o núcleo wasm tem ~30 MB e o build multithread exige COOP/COEP no site todo.
    - **Upload:** `PUT /api/restore/uploads` com o arquivo cru no corpo (capturas de GB; `formData()` leria tudo na memória), nome em `x-filename`, limite `RESTORE_MAX_UPLOAD_MB` (2048). Formatos pela extensão (`mpg`, `vob`, `avi`, `dv`, `mov`, `mp4`, `mkv`, `wmv`, `3gp`, `ts`…) e confirmados pelo ffprobe. Bordas (`cropdetect`) e entrelaçamento (`idet`) são medidos uma vez, nos primeiros 120 s. A faixa `dvd_nav_packet` das capturas de DVD obriga a escolher as faixas (`-map 0:v:0`).
    - **Editor de corte:** o navegador não toca MPEG-2/AVI/DV, então o servidor gera em segundo plano uma cópia leve 360p H.264 e uma régua de 40 miniaturas (~0,6 s para 10 s de vídeo; ~3 min para 1 h). Duas alças sobre a régua (arrastar mostra o quadro; setas ±0,5 s, Shift ±5 s), "Começar aqui"/"Terminar aqui" no quadro atual e "Ver trecho". Ao trocar de modo, o fim encolhe para caber no limite.
    - **Prévia de cor:** 1 quadro (onde o vídeo está parado) com a mesma cadeia da limpeza e cada uma das 7 cores, mais a original em pixel quadrado: 8 JPEGs em ~0,5–0,6 s, guardados com o upload.
    - **Limites e estimativa:** `RESTORE_MAX_UPSCALE_SECONDS` (60) e `RESTORE_MAX_CLEAN_SECONDS` (1800) por job; estimativa = trecho × `RESTORE_UPSCALE_FACTOR` (110 s de GPU por segundo) ou × `RESTORE_CLEAN_FACTOR` (1,7). O selo fica neutro, amarelo, laranja e vermelho acima de cada passo de `RESTORE_WARN_MINUTES` (20, 40, 60; pedido do dono).
    - **Job:** `screen: "restore"`; a limpeza roda no próprio worker (sem acordar o ComfyUI no modo "Só limpar"); no upscale, um prompt por bloco de `RESTORE_CHUNK_FRAMES` (601, 4n+1; o último bloco é completado e cortado de volta), tempo limite por bloco `RESTORE_CHUNK_TIMEOUT_MINUTES` (90). O estado (`chunksDone`, `promptId`) fica no job: reiniciado, o worker segue do bloco que faltava. Intermediários na área `work` do storage, apagados no fim (sucesso, erro ou cancelamento).
    - **Medido (RTX 5060 Ti 16 GB):** 2 s de `a.mpg` (captura real de DVD do dono, 720×480 8:9, progressiva) em 2 blocos (33 + 27 quadros) → 976×720, 60 quadros exatos, áudio, **259 s** (~130× o trecho). "Só limpar" de 2 s: 7 s no Mac (3,5×; o script mediu 1,7× na máquina dele).
    - **Riscos conhecidos:** a fila é única, então um upscale de 60 s (~2 h) segura Imagem/Vídeo/Música; o "Só limpar" também ocupa a fila (CPU). Rostos com borrado podem ganhar textura inventada; pequeno salto a cada bloco (~10 s, porque o `bwdif` dobra a taxa de quadros). O ComfyUI guarda os blocos enviados em `input/` (a API não apaga).
    - **Não verificado:** captura entrelaçada real com upscale (só a sintética foi medida), formatos AVI/DV/VOB reais, fita de 1 h (tempo da cópia leve e do upload) e o build arm64 da imagem.
    - **SeedVR2 v2 (2026-10-26, a pedido do dono):** o upscale passa a usar o `usecases/vhs-upscale-v2` (custom node do numz, SeedVR2 3B **GGUF Q8_0**, lotes de 21 quadros, `lab`, VAE em blocos de 512), ~3× mais rápido que o SeedVR2 nativo no teste do dono (150 s contra 411 s para 3 s). Grafo `restore_seedvr2_v2_api.json`; o nó recebe o **lado menor** (`resolution` 720) e mantém a proporção, então um vídeo em pé sai com 720 de largura (no v1, 720 de altura). A v1 fica como alternativa: `RESTORE_UPSCALER=native` (padrão `gguf`), para um ComfyUI sem o custom node. `RESTORE_UPSCALE_FACTOR` passa a ser opcional e o padrão segue o upscaler (50 no `gguf`, 110 no `native`). Limite de 60 s mantido (decisão do dono), agora ~50 min. Medido: 8,8 s de `a.mpg` em 2 blocos (181 + 89 quadros) → 972×720 (o nó arredonda a largura em pares), 270 quadros exatos, áudio, **421 s** (~48× o trecho, contra ~130× da v1 no mesmo arquivo). Risco: o pico de VRAM da v2 chegou a 15,6 GB nos testes do dono com blocos de 601 quadros; se faltar memória, `RESTORE_CHUNK_FRAMES=301`.

33. **Menu de trabalhos** (2026-10-26, a pedido do dono): ao sair da tela ou fechar o app, o trabalho continuava no servidor mas sumia da interface. Agora um botão no cabeçalho (ícone de download, contador do que está em andamento, ponto verde para o que terminou sem ser visto) abre uma lista com os trabalhos **deste aparelho** (decisão do dono: opção A; o app não tem login, então não lista os de outros aparelhos).
    - **Guardado no navegador:** `localStorage` `bigos.jobs.v1` com id, tela, o texto (ou o nome do vídeo), o efeito, o pedido como foi enviado (para "Tentar de novo") e a hora; some depois de `RETENTION_HOURS`, quando o servidor já apagou o arquivo. O estado vem do servidor: `GET /api/jobs?ids=1,2,3` (null para trabalho que o servidor não tem mais, que sai da lista), consultado a cada 2 s só enquanto há trabalho em andamento.
    - **Lista:** tipo, situação (na fila · N na frente, rodando · %, pronto · há N min, não deu certo, cancelado), barra de progresso, miniatura da imagem pronta; "Abrir", "Baixar", "Tentar de novo" e o **X que cancela** (o mesmo cancelamento da tela: tira da fila do ComfyUI e interrompe o que está rodando). "Limpar concluídos" tira os terminados da lista.
    - **Aviso e título:** um aviso no canto quando um trabalho termina fora da tela que o mostra (some em 8 s, com "Abrir"), e o título da aba ganha "(N)" com os terminados ainda não vistos.
    - **Reabrir:** cada envio põe `?job=<id>` no endereço (sem recarregar a tela); "Abrir", recarregar ou um link mostram o resultado na tela certa. O formulário não volta preenchido, só o resultado.
    - **Diferença do protótipo:** no celular a lista abre como menu suspenso de largura cheia, não como folha de baixo; o tempo restante só existe na estimativa da Restauração e não aparece na lista.

34. **Modelos de imagem: Krea 2 Turbo e Flux 3 Klein** (2026-10-26, a pedido do dono, depois do spike de modelos `scripts/spikes/models.ts`, relatório publicado com saídas e tempos):
    - **Escolha do dono:** Krea 2 Turbo para Qualidade **Normal**, Flux 3 Klein para **Alta** e para **todo pedido com imagens** (edição e referências). Vídeo continua no MiniMax H3 TaoMate: no spike ele ganhou do H3 Turbo v4, do LTX 2.3 e do Wan 2.2 5B em todos os casos e no tempo.
    - **Fundo transparente continua no Qwen-Image 2.1** (escolha do dono): Krea, Flux e MOSS não geram canal alfa — pintam um xadrez falso ou fundo branco. Com a caixa marcada o backend usa os grafos antigos (`t2i`/`edit`, com `STEPS_NORMAL`/`STEPS_HIGH`); sem ela, os novos. Função pura `imageWorkflow` em `src/lib/jobs/request.ts`.
    - **Grafos** `t2i_krea_api.json`, `t2i_flux_api.json` e `edit_flux_api.json`, gerados por `scripts/derive-effect-workflows.py` a partir de `../comfyui-workflows` (#38, #39). O LLM de reescrita que vem nos templates foi **tirado** (escolha do dono): a etapa final do app (decisão 24) já manda o prompt em inglês, e o do Flux não vê as fotos. Steps, cfg e sampler ficam os do template; o backend escreve `@prompt.text`, `@latent_size` e `@sampler.seed`.
    - **Flux com imagens não tem workflow testado no repositório de workflows:** usa a receita do Flux 2 Klein — cada imagem reduzida/ampliada para 1 MP (`ImageScaleToTotalPixels`), `VAEEncode` e um `ReferenceLatent` encadeado no positivo e no negativo. O backend clona a cadeia `@image_1`/`@ref_scale_1`/`@ref_encode_1`/`@ref_pos_1`/`@ref_neg_1` para cada imagem (`buildFluxEdit`). As menções `<imageN>` seguem no texto; o Flux não tem índice de imagem, mas acertou "a mulher da imagem 1 com a jaqueta da imagem 2" e 3 fotos ao mesmo tempo no spike.
    - **"Original" no Flux:** não há `switch`; o backend escreve o tamanho da `image_1` como foi enviada (já em múltiplos de 32, §7). Critério do §13 verificado: 1000×750 → 992×736.
    - **Medido (RTX 5060 Ti 16 GB):** no spike, com o LLM do template ainda ligado, Krea 1 MP 14–22 s e 4 MP 84 s; Flux 1 MP 13–22 s e 4 MP 48 s; Flux com 1–3 fotos 20–39 s. Pelo app (sem o LLM do template, mas com o LLM do app fora do ar): Flux Alta 1 MP 42 s; Krea 16:9 2 MP 60 s; **10 fotos** (o máximo do app) 1 MP: 207 s pelo app, sem estourar a VRAM; 3 fotos a 4 MP 16:9: 106 s. Os tempos pelo app incluem a espera do LLM indisponível. Aceite (§13) 17/17 com os modelos novos.
    - **RAM do host (descoberta do spike):** pico do processo do ComfyUI — Flux 6,8 GB, Krea 8,7 GB, Qwen 12,2 GB, H3 17,6 GB, H3 Turbo v4 20,5 GB, LTX 22,1 GB. O LLM no mesmo host (strata, ~51 GB de 61 GB) deixa ~8 GB: o ComfyUI **travou** no 1º vídeo do H3 e precisou ser reiniciado. Requisito do ambiente: deixar livres para o ComfyUI ~11 GB (Flux), ~13 GB (Krea), ~16 GB (Qwen) e **~22 GB para vídeo (H3)**.
    - **A validar:** qualidade do Krea com prompt em português quando o LLM está fora do ar (o texto vai como digitado; no teste saiu a cena certa); Flux com 10 fotos de assuntos diferentes (só um teste, colagem); se a Qualidade deve sumir da tela quando há imagens.
    - **Visto no spike, sem mudança agora:** o H3 escreve a fala pedida como **legenda queimada** no vídeo ("Bom dia!").

35. **Vídeo em dois passes (técnica "DENO", Ep48)** (2026-11-04, a pedido do dono, depois do spike `scripts/spikes/h3-2pass.ts` com os workflows de `workflows/news/`): os dois grafos de vídeo trocaram o passe único de 3 passos (TaoMate) por dois passes.
    - **Grafo:** 1º passe com 8 passos (`euler`, `simple`, LoRA Acc-8Step) a **2/3 do tamanho final** (múltiplos de 32, `videoPass1Size`) → `LTXVSeparateAVLatent` → `MinimaxH3LatentUpscaler3D` (modo "target dimensions", tamanho final exato) → áudio **congelado** (`SolidMask` 0 + `SetLatentNoiseMask`) → 2º passe só com os **2 últimos sigmas**, com a LoRA refinadora Open-H3 2K. Sem referências: modelo FL2VA e Acc-8Step FL2VA nos dois passes. Com referências: **DenoMix v3** (Ref2VA), Acc-8Step Ref2VA no 1º e DMD no 2º. Títulos novos: `@upscale` (`mode.width`/`mode.height` = tamanho final), `@sparse`, `@pass2_attention`, `@pass2_head_groups`, `@pass2_ff_chunks`. Modelos e nós no README.
    - **Atenção no 2º passe:** até `VIDEO_SPARSE_MAX_SECONDS` (8 s) usa `BlockSparseAttention` (sol-attn, τ 1,3), que **não funciona junto** com os patches de pouca VRAM (`minimax_block_lowmem_forward() got an unexpected keyword argument 'attention'`), então o builder tira `@pass2_head_groups`/`@pass2_ff_chunks`. Acima disso, atenção densa com os patches: aos 15 s o esparso ficou chuviscado.
    - **Por que (avaliação do dono, mesma seed):** o passe único antigo foi o pior em qualidade, aderência ao prompt e principalmente **som**; denso e esparso ficaram parecidos em 5 s. Aos 15 s todos ficaram um pouco chuviscados (não é compressão: crf 18, ~11 Mbps), o denso menos, e **só o denso saiu com o áudio certo**. Testados e descartados: refino com 3 passos (pior), o antigo com 6 sigmas (horrível), passe único com sparse.
    - **Medido (RTX 5060 Ti 16 GB, tempo de execução no `/history`, 1344×768):** 5 s sem referência: antigo 129 s, 2 passes esparso 82 s, denso 210 s (frio); 5 s com referência: antigo 141 s, denso 104 s (quente). 15 s sem referência: antigo 590 s, esparso 683 s, **denso 830 s**. Não medido: 15 s a 1080p (estimativa ~25–30 min, dentro dos 40 de `VIDEO_JOB_TIMEOUT_MINUTES`).
    - **Barra de progresso por etapas** (`src/lib/jobs/progress.ts`): o ComfyUI reporta 0→100% por nó, e a barra enchia no 1º passe e ficava parada em 100% por 1–3 min. Agora cada etapa tem sua faixa — 1º passe 0–50%, upscale 50–55%, 2º passe 55–80%, decodificação 80–95%, gravação 95–100% —, a partir do nó que o evento informa (`progress.node` e `executing`). Verificado pelo app num vídeo de 5 s: a barra anda até 1 sem parar.
    - **Upscale de vídeo RTX (Ep48, `ComfyUI_Nvidia_VFX_Nodes`):** testado contra o SeedVR2 da aba Restaurar: 10–13 s por vídeo de 10 s contra ~9 min, mas o dono achou o SeedVR2 **muito melhor**. Fica o SeedVR2; o grafo RTX só em `workflows/news/` (spike `scripts/spikes/rtx-vsr.ts`).

**Descobertas (v0.4)**
- **Exports de API corrigidos à mão (2026-09-25):** os JSONs em `workflows/api/` vieram sem os títulos `@…` e, no edit, com `ResolutionSelector`, `ImageCompare` e um 2º `LoadImage`. Com autorização do dono, os títulos foram adicionados e esses nós removidos direto no JSON (sem reexportar); `width`/`height` do edit ficaram como valores (1024 × 1024). `check-workflows.mjs` passa.
- **`resolution` também existe no t2i** (valor `1024` no export), ao contrário do que dizia §9.2. Pelo tooltip do nó (abaixo), ele só redimensiona imagens de referência; sem imagens não tem efeito. O backend não mexe nele no t2i.
- **`resolution` (tooltip do nó, `GET /object_info`):** "Reference images are resized to about resolution x resolution pixels, at multiples of 32, preserving aspect ratio. 0 keeps each reference at its own size, rounded to a multiple of 32." Faixa 0–4096, passo 32. Ou seja: é um orçamento em pixels (1024 ≈ 1 MP), e `0` confirma o comportamento de §7. Falta confirmar se o arredondamento é para cima, para baixo ou ao mais próximo (irrelevante depois da decisão 9).
- **Entradas de imagem:** `images` é um `COMFY_AUTOGROW_V3` com nomes `image_1` … `image_16` (mínimo 0). No JSON de API aparecem como `images.image_N`. O nó aceita 16; o app limita a `MAX_REFS` (10).

**Resultados dos spikes do Marco 1 (2026-09-25, ComfyUI 0.37.0 em `comfy.bigode.ai`, seed 42, 25 passos; script `scripts/spikes/m1.ts`)**
- **Limite "2048" → é orçamento de pixels, não lado.** 2048 × 2048, 2720 × 1536 e 1536 × 2720 geraram sem erro e sem duplicação/deformação visível (~125 s cada). Os presets de 4 MP do §5 ficam como estão.
- **VRAM:** sem OOM em nenhum caso de 4 MP. `vram_free` oscila entre 1,3 e 6,7 GB entre execuções (o ComfyUI descarrega/recarrega modelos), então não serve como medida fina; os limites `MAX_PIXELS = MAX_INPUT_PIXELS = 4 MP` ficam. Falta medir edição com 10 referências (Marco 3).
- **Tempo:** 1 MP ≈ 18 s; 4 MP ≈ 125 s (25 passos, GPU livre). A 1ª execução após ociosidade leva ~35 s (carga dos modelos).
- **Prompts em português:** 3 pares PT × EN com a mesma seed deram qualidade equivalente (inclusive texto "Café do Zé" renderizado no PT). Não é preciso tradução.
- **Alfa ponta a ponta (t2i):** `SaveImageAdvanced` + `/view` preservam o alfa. Com o embrulho, 59–73% dos pixels ficam com alfa < 16 e o recorte é limpo. **Sem o embrulho a saída também é RGBA**, com alfa entre 204 e 255 em 10–40% dos pixels (ruído) → decisão v0.4 de remover o alfa quando o checkbox está desligado (§8.2) e critério de aceite ajustado (§13).
- **Embrulho em inglês + prompt em português:** mesma fração de transparência que o prompt em inglês (59% vs 60%; 72,5% vs 73%). Sem impacto.
- **Qualidade (Marco 2):** 1 MP, mesma seed: Normal (25 passos) 17,9 s; Alta (40 passos) 26,6 s (+49%).
- **Saída no `/history`:** `outputs["<id do @save>"].images[0] = { filename, subfolder, type: "output" }`.

**Resultados dos spikes do Marco 3 (2026-09-25; script `scripts/spikes/m3.ts`, pela API do app)**
- **`resolution = 0` / Original:** com a `image_1` já ajustada a múltiplo de 32 pelo backend (decisão 9), a saída tem **exatamente** o tamanho enviado: 1000×750 → 992×736; 3000×2000 → reduzida a 2496×1664 (saída igual, 249 s); 300×300 → ampliada a 512×512.
- **Injeção de imagens:** o grafo dinâmico (clonar `@image_1`, ligar `images.image_N`) funciona com 2 e com 10 imagens; o ComfyUI aceita os ids de nó gerados (`470_image_2` …). Com 10 referências o modelo colocou todos os objetos na cena. **Não precisa de um JSON por quantidade.**
- **VRAM com referências → divergência, limite novo.** 10 referências de ~4 MP (≈ 42 MP no total) estouram a memória no `TextEncodeQwenImage21` ("Allocation on device 0 would exceed allowed memory"). 10 × 1 MP (10 MP) funciona (267 s); 10 × 2 MP (≈ 20 MP) passa do encoder, mas estoura o `JOB_TIMEOUT_MINUTES` de 15 min (o app interrompe corretamente). **Decisão v0.4:** novo limite `MAX_REFS_TOTAL_PIXELS` (padrão 10.485.760 = 10 × 1 MP) para a soma dos pixels de todas as imagens de um pedido; acima dele o backend reduz todas pelo mesmo fator (múltiplos de 32) e avisa o usuário no resultado. Precisa ser ≥ `MAX_INPUT_PIXELS`, para a Editar (1 imagem) nunca ser afetada.
- **Referência com proporção diferente do tamanho pedido:** referência 16:9 com saída 9:16 → o modelo recompõe a cena na proporção pedida (sem esticar).
- **Editar com outra proporção:** o modelo **reenquadra** a cena, não estica: em 1:1 afasta, em 16:9 aproxima e corta, em 9:16 estende parede e chão; o objeto perde parte da fidelidade (é redesenhado). Como o enquadramento é decidido pelo modelo, uma prévia não seria fiel → **basta o aviso** na UI.
- **Observação aberta (qualidade do modelo, não do pipeline):** com 2 referências (coruja em fundo branco + cafeteria), em qualquer ordem e com prompts em PT e EN, o modelo devolveu a cafeteria sem a coruja; os grafos enviados estavam corretos (conferido no `/history`). Com 10 referências a coruja apareceu. Vale testar mais combinações antes de prometer "juntar duas imagens" na UI.

**Resultados do spike do Marco 4 — transparência na edição (2026-09-25; `scripts/spikes/m4.ts`)**
- **Funciona quando a `image_1` já é um objeto/personagem sobre fundo simples:** coruja em fundo claro (Editar "chapéu de mago", Gerar com 1 e 2 referências) → 65–69% dos pixels com alfa < 16, recorte limpo.
- **Não funciona em fotos com cenário completo:** bicicleta na parede → 0% transparente, com PT, EN e instrução explícita ("keep only the bicycle… remove the wall"). Além disso o embrulho **piora** a foto (cores lavadas, aspecto "HDR") e a edição pedida pode ser ignorada.
- **Comportamento implementado (provisório, v0.4):** o checkbox continua nas duas telas; na Editar o texto de ajuda explica o limite; o backend mede o resultado e, se foi pedida transparência e menos de 5% dos pixels ficaram transparentes, avisa o usuário ("Não foi possível deixar o fundo transparente nesta imagem…").
- **Decisão pendente do dono (§8.2 previa isto):** (a) manter como está; (b) tirar o checkbox da Editar; (c) no MVP, remover o fundo por pós-processamento (fora do escopo atual e exige dependência nova).

**Checklist do §13 (Marco 4, 2026-09-25)** — `pnpm acceptance` roda os itens marcados com (auto) contra o app e o ComfyUI reais: 10/10 passaram.
- ✅ Gerar sem mexer em nada → PNG 1024 × 1024 pelo t2i (auto; t2i garantido pelo teste de `planJob`).
- ✅ Presets: as 21 combinações conferidas por teste unitário contra a tabela do §5; geração real conferida em 1024², 2048², 2720×1536, 1536×2720, 1376×768, 768×1376 e 1920×1088 (Marcos 1–3). Nem todas as 21 foram geradas de verdade (custo de GPU). Campos bloqueados: conferido no navegador.
- ✅ Manual: campos abertos, arredondamento com aviso ao sair do campo, backend rejeita inválido (auto); 1280 × 736 gerado (auto e no navegador).
- ✅ Gerar com referências: workflow de edição a partir da 1ª imagem (teste de `planJob`); `<image1>`/`<image2>` e ordem respeitada no grafo (conferido no `/history`); 10 aceitas (spike M3) e 11ª rejeitada (auto e no navegador).
- ✅ Editar, Original: sem seletor de resolução (navegador); saída = dimensões enviadas, ≤ 31 px de diferença da original (auto).
- ✅ Editar, outra proporção/Manual: `switch = true` com os valores calculados (teste de `buildEdit` + spike M3); aviso de proporção diferente (navegador).
- ✅ Editar, imagem acima do limite: reduzida com aviso (auto), 4 MP de edição sem estourar VRAM (spike M3).
- ✅ Qualidade: Alta = 40 passos, +49% de tempo (Marco 2).
- ✅ Fundo transparente: Gerar e Editar com objeto em fundo simples ≥ 5% alfa < 16 (auto); preview xadrez (navegador); desligado → prompt inalterado (teste) e PNG sem alfa (auto). ⚠️ Em fotos com cenário, a Editar não fica transparente (ver acima).
- ✅ Geral: duas execuções sem seed diferem (auto); com a GPU ocupada o 2º pedido mostra "Na fila" com 1 na frente (auto e no navegador).
- **Não verificado:** Playwright (opcional na stack, não adicionado para evitar dependência); navegadores além do Chrome; tema escuro.

**A definir**
- **Rótulos e padrões:** Pequeno / Médio / Grande e o padrão 1 MP são sugestões; "Alta" = 40 passos é proposta.
- **Original com resolução:** hoje "Original" mantém as dimensões e esconde a resolução. Permitir "proporção da imagem + 1/2/4 MP" (para ampliar mantendo a proporção) é possível, mas fica fora por enquanto.

**A validar em teste**
- ✅ *(Marco 1: orçamento de pixels; ver resultados acima)* **Limite "2048":** se as notas do template significam 2048 por lado ou 2048² em pixels. Se for por lado, os presets 16:9 e 3:2 de 4 MP (lado de 2720 e 2496) precisam de outro cálculo.
- ✅ *(Marco 3: saída exata com a imagem pré-ajustada)* **`resolution = 0`:** que realmente não redimensiona (além do múltiplo de 32) com imagens de tamanhos variados.
- ✅ *(Marco 3: grafo dinâmico funciona com até 10)* **Injeção de imagens:** nomes reais de `images.image_N` no JSON de API e se o grafo dinâmico de §9.3 funciona; senão, um JSON por quantidade.
- ✅ *(removido; `width`/`height` são valores simples nos dois JSONs)* **`ResolutionSelector`:** se removê-lo deixa `width`/`height` como valores simples no export.
- ✅ *(Marco 3: novo limite `MAX_REFS_TOTAL_PIXELS`)* **VRAM:** limites reais de `MAX_PIXELS` e `MAX_INPUT_PIXELS`, incluindo 10 referências e o preset de 4 MP.
- ✅ *(Marco 1: qualidade equivalente)* **Prompts em português:** os exemplos dos templates são em inglês; testar e, se a qualidade cair, considerar tradução automática.
- ✅ *(Marco 3: recompõe)* **Proporção diferente de `image_1`:** comportamento quando a tela Gerar usa referências com proporção distinta do tamanho pedido.
- ✅ *(Marco 1: funciona no t2i)* **Alfa ponta a ponta:** se `SaveImageAdvanced` e `/view` preservam o canal alfa e se o prompt embrulhado produz mesmo fundo transparente no t2i (é o único workflow em que o template descreve isso).
- ⚠️ *(Marco 4: só com objeto em fundo simples; decisão pendente)* **Transparência na edição:** se o embrulho funciona no workflow de edição, inclusive com referências. Se não funcionar, o checkbox fica só na tela Gerar ou a Editar passa a usar outra formulação.
- ✅ *(Marco 3: reenquadra; basta o aviso)* **Editar com proporção diferente da original:** se o modelo recorta, estica ou desloca o conteúdo. Isso decide se basta o aviso ou se a UI precisa mostrar uma prévia do enquadramento **(proposta)**.
- ✅ *(Marco 1: sem impacto)* **Embrulho em inglês com prompt em português:** se a mistura afeta a qualidade ou a transparência.

**Futuro (fora do MVP):** autenticação e histórico por usuário.

## 15. Referências

- Template t2i: `image_qwen_image_2_1_t2i.json` (Comfy-Org/workflow_templates)
- Template edição: `image_qwen_image_2_1_image_edit.json` (Comfy-Org/workflow_templates)
- Modelos: https://huggingface.co/Comfy-Org/Qwen-Image-2.1
