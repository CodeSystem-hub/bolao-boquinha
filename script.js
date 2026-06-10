// ================= CONFIGURAÇÃO Google Apps Script =================
// ID informado: AKfycbwnmq6IZqb5qmucrd9yUC47xX972tG-Z_YeT3T9qoMWbhBeZ3GplaUn5n5oDTWYc6qI
// O Web App deve retornar as contagens por placar exato e bloquear a terceira aposta igual.
const GOOGLE_SHEETS_WEBAPP_URL = "https://script.google.com/macros/s/AKfycbwnmq6IZqb5qmucrd9yUC47xX972tG-Z_YeT3T9qoMWbhBeZ3GplaUn5n5oDTWYc6qI/exec";
const LIMITE_POR_PLACAR = 2;
const VALOR_APOSTA = 20;
const PERCENTUAL_PREMIO_APOSTADOR = 80;
const PERCENTUAL_BANCA = 20;
const PIX_COPIA_COLA = "00020101021126440014br.gov.bcb.pix0122christofkaua@gmail.com5204000053039865802BR5923CHRISTOF K S NASCIMENTO6008SAO LUIS62070503***6304C8E7";

let contagemAtual = {};
let carregando = false;
let usandoWebAppReal = false;
let timerConsultaPlacar = null;
let ultimaAposta = null;

const nomeInput = document.getElementById("nomeApostador");
const telefoneInput = document.getElementById("telefone");
const placarBrasilInput = document.getElementById("placarBrasil");
const placarMarrocosInput = document.getElementById("placarMarrocos");
const placarSelecionado = document.getElementById("placarSelecionado");
const listaPlacares = document.getElementById("listaPlacares");
const btnApostar = document.getElementById("btnApostar");
const statusDiv = document.getElementById("statusMsg");
const avisoRegra = document.getElementById("avisoRegra");
const pixModal = document.getElementById("pixModal");
const fecharPixModal = document.getElementById("fecharPixModal");
const pixResumo = document.getElementById("pixResumo");
const pixCopiaCola = document.getElementById("pixCopiaCola");
const copiarPix = document.getElementById("copiarPix");
const pixCopyStatus = document.getElementById("pixCopyStatus");
const comprovantePix = document.getElementById("comprovantePix");
const nomeComprovante = document.getElementById("nomeComprovante");
const enviarComprovante = document.getElementById("enviarComprovante");

function validarUrlReal() {
    return GOOGLE_SHEETS_WEBAPP_URL.includes("script.google.com/macros/s/") &&
        GOOGLE_SHEETS_WEBAPP_URL.endsWith("/exec");
}

function normalizarPlacar(valor) {
    if (!valor) return "";

    const texto = String(valor)
        .trim()
        .toLowerCase()
        .replace(/\s+/g, " ")
        .replace(/-/g, " x ")
        .replace(/\s*[x×]\s*/g, " x ");

    const partes = texto.match(/^(\d{1,2}) x (\d{1,2})$/);
    if (!partes) return "";

    return `${Number(partes[1])} x ${Number(partes[2])}`;
}

function obterPlacarSelecionado() {
    const golsBrasil = placarBrasilInput.value;
    const golsMarrocos = placarMarrocosInput.value;

    if (golsBrasil === "" || golsMarrocos === "") return "";

    return normalizarPlacar(`${golsBrasil} x ${golsMarrocos}`);
}

function definirStatus(mensagem, tipo = "info") {
    statusDiv.textContent = mensagem;
    statusDiv.className = `status-msg ${tipo}`;
}

function definirAviso(mensagem, tipo = "info") {
    avisoRegra.textContent = mensagem;
    avisoRegra.className = `rule-card ${tipo}`;
}

function gerarApostaId() {
    return `aposta-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function abrirModalPix(aposta) {
    const { nome, telefone, placar } = aposta;
    ultimaAposta = aposta;
    pixResumo.textContent = `Valor: R$ ${VALOR_APOSTA.toFixed(2).replace(".", ",")} · Palpite: Brasil ${placar} Marrocos · ${nome} · ${telefone}`;
    pixCopiaCola.value = PIX_COPIA_COLA;
    comprovantePix.value = "";
    nomeComprovante.textContent = "Nenhum arquivo selecionado.";
    enviarComprovante.disabled = true;
    pixCopyStatus.textContent = "";
    pixModal.classList.add("open");
    pixModal.setAttribute("aria-hidden", "false");
    document.body.style.overflow = "hidden";
    copiarPix.focus();
}

function fecharModalPix() {
    pixModal.classList.remove("open");
    pixModal.setAttribute("aria-hidden", "true");
    document.body.style.overflow = "";
}

async function copiarCodigoPix() {
    pixCopiaCola.select();
    pixCopiaCola.setSelectionRange(0, pixCopiaCola.value.length);

    try {
        if (navigator.clipboard && window.isSecureContext) {
            await navigator.clipboard.writeText(pixCopiaCola.value);
        } else {
            document.execCommand("copy");
        }
        pixCopyStatus.textContent = "Código Pix copiado.";
    } catch (error) {
        console.error("Erro ao copiar Pix:", error);
        pixCopyStatus.textContent = "Não foi possível copiar automaticamente. Selecione o código e copie manualmente.";
    }
}

function validarComprovante(file) {
    if (!file) return "Selecione um comprovante.";

    const tiposPermitidos = ["application/pdf", "image/png", "image/jpeg", "image/jpg", "image/webp"];
    const ehImagemGenerica = file.type.startsWith("image/");
    const ehPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");

    if (!tiposPermitidos.includes(file.type) && !ehImagemGenerica && !ehPdf) {
        return "Envie uma imagem ou arquivo PDF.";
    }

    if (file.size > 8 * 1024 * 1024) {
        return "O comprovante deve ter no máximo 8 MB.";
    }

    return "";
}

function arquivoParaBase64(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
            const resultado = String(reader.result || "");
            resolve(resultado.split(",")[1] || "");
        };
        reader.onerror = reject;
        reader.readAsDataURL(file);
    });
}

function normalizarContagens(data) {
    const contagens = {};

    if (!data) return contagens;

    const origem = data.contagens || data.counts || data.placares || data.apostas || data.data || data.rows || data;

    if (Array.isArray(origem)) {
        origem.forEach((item) => {
            const placar = normalizarPlacar(
                typeof item === "string" ? item : item.placar || item.resultado || item.score
            );
            if (!placar) return;

            const quantidade = item.quantidade ?? item.count ?? item.total;
            contagens[placar] = quantidade === undefined
                ? Number(contagens[placar] || 0) + 1
                : Number(quantidade || 0);
        });
        return contagens;
    }

    if (typeof origem === "object") {
        Object.entries(origem).forEach(([chave, valor]) => {
            const placar = normalizarPlacar(chave);
            if (!placar) return;

            if (typeof valor === "object" && valor !== null) {
                contagens[placar] = Number(valor.quantidade ?? valor.count ?? valor.total ?? 0);
            } else {
                contagens[placar] = Number(valor || 0);
            }
        });
    }

    return contagens;
}

function atualizarListaPlacares() {
    const entradas = Object.entries(contagemAtual)
        .filter(([, quantidade]) => Number(quantidade) > 0)
        .sort(([placarA], [placarB]) => placarA.localeCompare(placarB, "pt-BR", { numeric: true }));

    if (entradas.length === 0) {
        listaPlacares.innerHTML = '<span class="empty-list">Nenhum placar registrado ainda.</span>';
        return;
    }

    listaPlacares.innerHTML = entradas.map(([placar, quantidade]) => {
        const lotado = quantidade >= LIMITE_POR_PLACAR;
        return `<span class="score-chip ${lotado ? "full" : ""}">${placar} · ${quantidade}/${LIMITE_POR_PLACAR}</span>`;
    }).join("");
}

function atualizarInterfacePlacar() {
    const placar = obterPlacarSelecionado();
    const quantidade = placar ? Number(contagemAtual[placar] || 0) : 0;
    const vagas = LIMITE_POR_PLACAR - quantidade;

    btnApostar.disabled = carregando;

    if (!placar) {
        placarSelecionado.textContent = "Palpite: informe o placar";
        definirAviso("Cada placar exato permite no máximo 2 apostas iguais.", "info");
        atualizarListaPlacares();
        return;
    }

    placarSelecionado.textContent = `Palpite: Brasil ${placar} Marrocos`;

    if (quantidade >= LIMITE_POR_PLACAR) {
        definirAviso(`O placar ${placar} já possui 2 apostas. Escolha outro placar.`, "error");
        btnApostar.disabled = true;
    } else {
        definirAviso(`O placar ${placar} possui ${quantidade}/2 apostas. Ainda ${vagas} vaga(s).`, "success");
    }

    atualizarListaPlacares();
}

async function carregarContagemRemota() {
    if (!usandoWebAppReal) {
        contagemAtual = {};
        atualizarInterfacePlacar();
        definirStatus("Modo demonstração: configure a URL do Google Apps Script para salvar na planilha.", "warning");
        return;
    }

    try {
        definirStatus("Consultando placares já registrados...", "warning");
        const response = await fetch(`${GOOGLE_SHEETS_WEBAPP_URL}?action=getCounts&t=${Date.now()}`, {
            method: "GET",
            mode: "cors",
            headers: { "Accept": "application/json" }
        });

        if (!response.ok) throw new Error(`HTTP ${response.status}`);

        const data = await response.json();
        contagemAtual = normalizarContagens(data);
        definirStatus("Pronto para registrar sua aposta.", "success");
    } catch (error) {
        console.error("Erro ao carregar contagem:", error);
        definirStatus(`Não foi possível sincronizar com a planilha: ${error.message}`, "error");
    } finally {
        atualizarInterfacePlacar();
    }
}

async function consultarPlacarRemoto() {
    const placar = obterPlacarSelecionado();
    if (!placar || !usandoWebAppReal) return;

    try {
        definirStatus(`Consultando disponibilidade do placar ${placar}...`, "warning");
        const response = await fetch(`${GOOGLE_SHEETS_WEBAPP_URL}?action=getCounts&placar=${encodeURIComponent(placar)}&t=${Date.now()}`, {
            method: "GET",
            mode: "cors",
            headers: { "Accept": "application/json" }
        });

        if (!response.ok) throw new Error(`HTTP ${response.status}`);

        const data = await response.json();
        const contagens = normalizarContagens(data);

        if (Object.keys(contagens).length > 0) {
            contagemAtual = { ...contagemAtual, ...contagens };
        } else if (data.placar) {
            contagemAtual[normalizarPlacar(data.placar)] = Number(data.quantidade ?? data.count ?? data.total ?? 0);
        }

        atualizarInterfacePlacar();
        definirStatus(`Consulta concluída para o placar ${placar}.`, "success");
    } catch (error) {
        console.error("Erro ao consultar placar:", error);
        definirStatus(`Não foi possível consultar o placar agora: ${error.message}`, "error");
    }
}

async function obterQuantidadePlacarRemoto(placar) {
    const response = await fetch(`${GOOGLE_SHEETS_WEBAPP_URL}?action=getCounts&placar=${encodeURIComponent(placar)}&t=${Date.now()}`, {
        method: "GET",
        mode: "cors",
        headers: { "Accept": "application/json" }
    });

    if (!response.ok) throw new Error(`HTTP ${response.status}`);

    const data = await response.json();
    if (data.placar) {
        return Number(data.quantidade ?? data.count ?? data.total ?? 0);
    }

    const contagens = normalizarContagens(data);
    return Number(contagens[placar] || 0);
}

async function aguardarConfirmacaoRegistro(placar, quantidadeAnterior) {
    await new Promise((resolve) => setTimeout(resolve, 1200));
    const quantidadeAtualizada = await obterQuantidadePlacarRemoto(placar);
    contagemAtual[placar] = quantidadeAtualizada;
    atualizarInterfacePlacar();
    return quantidadeAtualizada > quantidadeAnterior;
}

async function enviarPayloadAppsScript(payload) {
    const body = new URLSearchParams();
    Object.entries(payload).forEach(([key, value]) => {
        body.append(key, value === undefined || value === null ? "" : String(value));
    });

    await fetch(GOOGLE_SHEETS_WEBAPP_URL, {
        method: "POST",
        mode: "no-cors",
        body
    });

    return {
        success: true,
        status: "sent_no_cors",
        message: "Dados enviados para o Apps Script."
    };
}

async function registrarApostaBackend(nome, telefone, placar, apostaId) {
    if (!usandoWebAppReal) {
        const quantidade = Number(contagemAtual[placar] || 0);
        if (quantidade >= LIMITE_POR_PLACAR) {
            return { success: false, message: `O placar ${placar} já possui 2 apostas.` };
        }

        contagemAtual[placar] = quantidade + 1;
        return { success: true, message: "Aposta registrada localmente." };
    }

    const payload = {
        action: "addAposta",
        apostaId,
        nome: nome.trim(),
        telefone: telefone.trim(),
        placar,
        resultado: placar,
        brasil: Number(placar.split(" x ")[0]),
        marrocos: Number(placar.split(" x ")[1]),
        valor: VALOR_APOSTA,
        percentualPremioApostador: PERCENTUAL_PREMIO_APOSTADOR,
        percentualBanca: PERCENTUAL_BANCA,
        timestamp: new Date().toISOString()
    };

    return enviarPayloadAppsScript(payload);
}

async function enviarComprovanteBackend(file) {
    if (!ultimaAposta) {
        return { success: false, message: "Aposta não encontrada para vincular o comprovante." };
    }

    if (!usandoWebAppReal) {
        return { success: true, message: "Comprovante selecionado localmente." };
    }

    const base64 = await arquivoParaBase64(file);
    return enviarPayloadAppsScript({
        action: "addComprovante",
        apostaId: ultimaAposta.apostaId,
        nome: ultimaAposta.nome,
        telefone: ultimaAposta.telefone,
        placar: ultimaAposta.placar,
        fileName: file.name,
        mimeType: file.type || "application/octet-stream",
        fileBase64: base64,
        timestamp: new Date().toISOString()
    });
}

[placarBrasilInput, placarMarrocosInput].forEach((input) => {
    input.addEventListener("input", () => {
        if (Number(input.value) < 0) input.value = 0;
        atualizarInterfacePlacar();
    });
});

placarMarrocosInput.addEventListener("input", () => {
    clearTimeout(timerConsultaPlacar);
    if (!obterPlacarSelecionado()) return;

    timerConsultaPlacar = setTimeout(() => {
        consultarPlacarRemoto();
    }, 500);
});

fecharPixModal.addEventListener("click", fecharModalPix);
pixModal.addEventListener("click", (event) => {
    if (event.target.matches("[data-close-pix]")) fecharModalPix();
});
copiarPix.addEventListener("click", copiarCodigoPix);
comprovantePix.addEventListener("change", () => {
    const file = comprovantePix.files[0];
    const erro = validarComprovante(file);

    if (erro) {
        nomeComprovante.textContent = erro;
        enviarComprovante.disabled = true;
        return;
    }

    nomeComprovante.textContent = `Selecionado: ${file.name}`;
    enviarComprovante.disabled = false;
});
enviarComprovante.addEventListener("click", async () => {
    const file = comprovantePix.files[0];
    const erro = validarComprovante(file);

    if (erro) {
        pixCopyStatus.textContent = erro;
        enviarComprovante.disabled = true;
        return;
    }

    enviarComprovante.disabled = true;
    enviarComprovante.textContent = "Enviando comprovante...";
    pixCopyStatus.textContent = "Enviando comprovante para a planilha...";

    try {
        const resposta = await enviarComprovanteBackend(file);
        if (resposta.success === false) {
            pixCopyStatus.textContent = resposta.message || "Não foi possível enviar o comprovante.";
            enviarComprovante.disabled = false;
            return;
        }

        pixCopyStatus.textContent = "Comprovante enviado. Obrigado!";
    } catch (error) {
        console.error("Erro ao enviar comprovante:", error);
        pixCopyStatus.textContent = `Erro ao enviar comprovante: ${error.message}`;
        enviarComprovante.disabled = false;
    } finally {
        enviarComprovante.textContent = "Enviar comprovante";
    }
});
document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && pixModal.classList.contains("open")) {
        fecharModalPix();
    }
});

btnApostar.addEventListener("click", async () => {
    if (carregando) {
        definirStatus("Processando solicitação, aguarde...", "warning");
        return;
    }

    const nome = nomeInput.value.trim();
    const telefone = telefoneInput.value.trim();
    const placar = obterPlacarSelecionado();

    if (!nome) {
        definirStatus("Informe seu nome completo.", "error");
        return;
    }

    if (!telefone) {
        definirStatus("Informe o telefone/WhatsApp.", "error");
        return;
    }

    if (!placar) {
        definirStatus("Informe o placar nos dois campos, exemplo: 2 x 1.", "error");
        return;
    }

    if (Number(contagemAtual[placar] || 0) >= LIMITE_POR_PLACAR) {
        definirStatus(`Não é possível apostar em ${placar}: esse placar já tem 2 apostas.`, "error");
        atualizarInterfacePlacar();
        return;
    }

    carregando = true;
    btnApostar.disabled = true;
    btnApostar.textContent = "Enviando...";
    definirStatus("Registrando aposta na planilha...", "warning");

    try {
        const quantidadeAnterior = Number(contagemAtual[placar] || 0);
        const aposta = {
            apostaId: gerarApostaId(),
            nome,
            telefone,
            placar
        };
        const resposta = await registrarApostaBackend(nome, telefone, placar, aposta.apostaId);

        const statusResposta = String(resposta.status || "").toLowerCase();
        const apostaEnviada = resposta.success !== false && !["error", "erro", "failed", "falha"].includes(statusResposta);

        if (apostaEnviada) {
            definirStatus("Aposta enviada. Confirmando registro na planilha...", "warning");
            const registroConfirmado = usandoWebAppReal
                ? await aguardarConfirmacaoRegistro(placar, quantidadeAnterior)
                : true;

            if (!registroConfirmado) {
                definirStatus("Aposta enviada, mas a planilha ainda não confirmou o registro. Verifique a implantação do Apps Script e tente novamente.", "error");
                return;
            }

            definirStatus("Aposta registrada. Agora faça o pagamento pelo Pix.", "success");
            abrirModalPix(aposta);
            nomeInput.value = "";
            telefoneInput.value = "";
            placarBrasilInput.value = "";
            placarMarrocosInput.value = "";
            await carregarContagemRemota();
        } else {
            const mensagem = resposta.message || "Falha ao registrar. Limite excedido ou erro interno.";
            definirStatus(mensagem, "error");
            await carregarContagemRemota();
        }
    } catch (error) {
        console.error(error);
        definirStatus(`Falha ao comunicar com Google Sheets: ${error.message}`, "error");
    } finally {
        carregando = false;
        btnApostar.textContent = "Confirmar aposta - R$ 20,00";
        atualizarInterfacePlacar();
    }
});

(function init() {
    usandoWebAppReal = validarUrlReal();
    carregarContagemRemota();
})();