# Workflows do ComfyUI

- `templates-ui/`: os dois templates originais do Comfy-Org (formato de UI, com subgraph). **Só referência.**
- `api/`: os workflows **exportados em API format**, que o backend realmente usa. Você gera esses arquivos (veja abaixo).

Arquivos esperados em `api/`: `api/t2i_api.json`, `api/edit_api.json`, `api/video_fl2va_api.json` e `api/video_ref2va_api.json`.

Os dois de vídeo (MiniMax H3, spec §14 decisão 28) foram derivados do `api/video_api.json` (o workflow com o nó `MiniMaxH3DirectorCS`, mantido só como referência): o Director foi trocado pelos nós nativos `MiniMaxH3ImageToVideo` (sem referências) e `MiniMaxH3ReferenceToVideo` (com referências), mais `MiniMaxH3SigmaShift`. Em 2026-11-04 (decisão 35) viraram **dois passes**, derivados de `news/video_*_2pass_api.json` (do workflow "Ep48 Deno MiniMax H3 R2V Turbo 8+2"), sem a prévia do 1º passe.

## Como exportar

Os nomes exatos dos menus podem variar conforme a versão do frontend do ComfyUI.

1. Atualize o ComfyUI e instale os modelos (spec §9.4). Abra cada template: arraste o JSON de `templates-ui/` para o canvas, ou use o menu de templates.
2. **Desempacote o subgraph** (clique com o botão direito no nó do subgraph e escolha a opção de desempacotar). Assim os nós internos (loaders, encoder, latent, KSampler) ficam no grafo principal e podem receber títulos.
3. **Remova nós que não devem existir no export:**
   - nos dois workflows: `ResolutionSelector` (o backend escreve `width`/`height` direto);
   - só no de edição: `ImageCompare` e o **segundo** `LoadImage` (era só um exemplo de roupa). Mantenha um único `LoadImage`.
4. **Ajuste valores:** no de edição, `resolution` do encoder em `0`. Os demais valores serão sobrescritos pelo backend; deixe os padrões do template.
5. **Renomeie os nós** (duplo clique no título, ou botão direito → Título) conforme a tabela abaixo. Um título por nó, sem repetir.
6. Ative **Dev mode options** nas configurações do ComfyUI e use **Save (API Format)**. Salve em `workflows/api/` como `api/t2i_api.json` e `api/edit_api.json`.
7. Valide:

```bash
node scripts/check-workflows.mjs
```

## Convenção de títulos

| Título | `class_type` | Inputs que o backend escreve | t2i | edit |
|--------|--------------|------------------------------|:---:|:----:|
| `@prompt` | `TextEncodeQwenImage21` | `prompt`, `negative_prompt` (+ `resolution` no edit) | ✓ | ✓ |
| `@latent_size` | `EmptyLatentImage` | `width`, `height` | ✓ | ✓ |
| `@sampler` | `KSampler` | `seed`, `steps`, `cfg`, `sampler_name`, `scheduler` | ✓ | ✓ |
| `@custom_size` | `ComfySwitchNode` | `switch` | | ✓ |
| `@image_1` | `LoadImage` | `image` (o backend clona este nó para `image_2` a `image_10`) | | ✓ |
| `@save` | `SaveImageAdvanced` | — (formato PNG fixo) | ✓ | ✓ |

Imagem sem Fundo transparente (spec §14, decisão 34): `t2i_krea_api.json`, `t2i_flux_api.json` e `edit_flux_api.json`, gerados por `python3 scripts/derive-effect-workflows.py` a partir de `38-krea2-turbo` e `39-flux3-klein` do `../comfyui-workflows` (sem o LLM de reescrita e sem `ResolutionSelector`). O `edit_flux` não vem de um workflow testado: é a receita do Flux 2 Klein montada pelo script.

| Título | `class_type` | Inputs que o backend escreve | krea | flux | edit_flux |
|--------|--------------|------------------------------|:----:|:----:|:---------:|
| `@prompt` | `CLIPTextEncode` | `text` | ✓ | ✓ | ✓ |
| `@latent_size` | `EmptyLatentImage` (Krea) / `EmptyFlux2LatentImage` | `width`, `height` | ✓ | ✓ | ✓ |
| `@sampler` | `KSampler` | `seed` (passos, cfg e sampler ficam os do template) | ✓ | ✓ | ✓ |
| `@image_1` | `LoadImage` | `image` | | | ✓ |
| `@ref_scale_1`, `@ref_encode_1`, `@ref_pos_1`, `@ref_neg_1` | `ImageScaleToTotalPixels`, `VAEEncode`, `ReferenceLatent` ×2 | — (o backend clona a cadeia para `_2` … `_N` e encadeia os `ReferenceLatent`) | | | ✓ |
| `@save` | `SaveImage` | — | ✓ | ✓ | ✓ |

Vídeo:

| Título | `class_type` | Inputs que o backend escreve | fl2va | ref2va |
|--------|--------------|------------------------------|:-----:|:------:|
| `@video` | `MiniMaxH3ImageToVideo` / `MiniMaxH3ReferenceToVideo` | `prompt`, `width`, `height`, `length` | ✓ | ✓ |
| `@seed` | `RandomNoise` | `noise_seed` | ✓ | ✓ |
| `@image_1` | `LoadImage` | `image` (clonado para `image_2` a `image_9`, ligados em `ref_images.ref_image_N`) | | ✓ |
| `@pass1_sampler` / `@pass2_sampler` | `SamplerCustomAdvanced` | — (só para dividir a barra de progresso) | ✓ | ✓ |
| `@upscale` | `MinimaxH3LatentUpscaler3D` | `mode.width`, `mode.height` (tamanho final; `@video` recebe 2/3) | ✓ | ✓ |
| `@sparse` | `BlockSparseAttention` | — (removido em vídeos acima de `VIDEO_SPARSE_MAX_SECONDS`) | ✓ | ✓ |
| `@pass2_attention` / `@pass2_head_groups` / `@pass2_ff_chunks` | `ModelAttentionBackend` / `MiniMaxLowVRAMAttention` / `MiniMaxChunkFeedForward` | — (os patches saem quando há `@sparse`) | ✓ | ✓ |
| `@save` | `VHS_VideoCombine` | — (mp4 h264 + áudio) | ✓ | ✓ |

Música (`audio_minimax_music_3.json`, spec §14 decisão 30; mantém o nome do export):

| Título | `class_type` | Inputs que o backend escreve |
|--------|--------------|------------------------------|
| `@music` | `MiniMaxMusic3TextEncode` | `caption`, `lyrics`, `max_duration` |
| `@seed` | `SeedNode` | `seed` (liga no encoder e no KSampler) |
| `@save` | `SaveAudioAdvanced` | — (MP3 V0) |

Efeitos de vídeo (spec §14, decisão 31). Gerados por `python3 scripts/derive-effect-workflows.py` a partir dos `workflow.api.json` testados em `../comfyui-workflows` (não são exports manuais): o script põe os títulos, insere o corte (`Video Slice`, nó `fx_trim`), tira as saídas de comparação e poda nós que não chegam a nenhuma saída. Rode de novo se aqueles workflows mudarem.

| Arquivo | Origem | Títulos (`class_type` → inputs que o backend escreve) |
|---------|--------|-------------------------------------------------------|
| `fx_clean_plate_api.json` | #60 LTX 2.3 Clean Plate | `@video_in` `LoadVideo` → `file`; `@trim` `Video Slice` → `duration`; `@prompt` / `@negative` `CLIPTextEncode` → `text`; `@seed` `RandomNoise` → `noise_seed`; `@first_frame` `LoadImage` → `image` (ramo em bypass, mas o arquivo precisa existir); `@save` `SaveVideo` |
| `fx_face_swap_api.json` | #17 LTX 2.3 head swap | `@video_in` `VHS_LoadVideo` → `video`, `custom_width`, `custom_height` (reduz vídeos maiores que `@max_side` ao carregar); `@duration` `PrimitiveFloat` → `value`; `@max_side` `PrimitiveInt` (só lido); `@image_1` `LoadImage` → `image` (rosto); `@prompt` `PrimitiveStringMultiline` → `value`; `@seed` `RandomNoise` → `noise_seed`; `@save` `SaveVideo` |
| `fx_animate_api.json` | #15 Wan Animate 2 | `@video_in` `LoadVideo` → `file`; `@trim` `Video Slice` → `duration`; `@size` `ResizeImageMaskNode` → `resize_type.width/height` (orientação do vídeo, pixels do template); `@image_1` `LoadImage` → `image` (personagem); `@prompt` / `@character` `PrimitiveStringMultiline` → `value`; `@seed` `SamplerCustom` → `noise_seed`; `@save` `SaveVideo` |
| `fx_character_swap_api.json` | #14 H3 Character Swap | `@video_in` `LoadVideo` → `file`; `@prepare` `H3RelayPrepareSource` → `duration_seconds`; `@image_1` `LoadImage` → `image` (personagem); `@subject` `CLIPTextEncode` → `text` (para o SAM, em inglês); `@seed` `H3RelayWindowPlan` → `seed`; `@save` `SaveVideo` |

Restauração (spec §14, decisão 32): `restore_seedvr2_api.json`, do `usecases/vhs-upscale/seedvr2_video.api.json` (template oficial de vídeo do SeedVR2), gerado pelo mesmo script com os ajustes que o `restore_vhs.py` aplica (blocos temporais automáticos, sobreposição 1, correção de cor `lab`): `@video_in` `LoadVideo` → `file`; `@size` `ResizeImageMaskNode` → `resize_type.width/height`; `@model` `UNETLoader` (3B, fixo); `@seed` `KSampler` → `seed`; `@save` `SaveVideo`. O script precisa de um clone com `usecases/` (ou de um `git archive` do `origin/main`). É a alternativa `RESTORE_UPSCALER=native`.

Restauração v2 (padrão, `RESTORE_UPSCALER=gguf`): `restore_seedvr2_v2_api.json`, do `usecases/vhs-upscale-v2/seedvr2_v2.api.json` (custom node do numz, SeedVR2 3B GGUF Q8_0, lotes de 21 quadros, `lab`, VAE em blocos de 512): `@video_in` `LoadVideo` → `file`; `@model` `SeedVR2LoadDiTModel` (3B Q8_0, fixo); `@upscale` `SeedVR2VideoUpscaler` → `resolution` (lado menor) e `seed`; `@save` `SaveVideo`.

O `SaveVideo` nativo devolve o arquivo em `outputs[id].images[0]` com `animated: [true]` (o `VHS_VideoCombine` usa `gifs`).

`width` e `height` moram no mesmo nó (`@latent_size`), e `seed`/`steps`/`cfg` no mesmo nó (`@sampler`).

## Pontos que só o export real responde (spec §14)

- Nome exato das entradas de imagem do encoder no JSON de API (esperado: `images.image_1` ... `images.image_N`).
- Se, sem o `ResolutionSelector`, `width` e `height` ficam como valores simples.
- Como o `SaveImageAdvanced` grava as opções de formato (`format`, `format.bit_depth`, `format.input_color_space`).

O validador avisa quando não encontra algo disso. Se o export divergir da spec, ajuste a spec, não o contrário.
