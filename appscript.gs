const SHEET_NAME = "Apostas";
const SPREADSHEET_ID = "";
const LIMITE_POR_PLACAR = 2;
const VALOR_APOSTA = 20;
const PERCENTUAL_PREMIO_APOSTADOR = 80;
const PERCENTUAL_BANCA = 20;
const FOLDER_COMPROVANTES = "Comprovantes Bolao";

const HEADERS = [
  "ID Aposta",
  "Data",
  "Nome",
  "Telefone",
  "Placar",
  "Gols Brasil",
  "Gols Marrocos",
  "Valor",
  "% Apostador",
  "% Banca",
  "Comprovante",
  "Status"
];

function doGet(e) {
  const sheet = getSheet();
  const params = e && e.parameter ? e.parameter : {};
  const action = String(params.action || "getCounts");
  const placar = normalizarPlacar(params.placar || "");

  if (action === "getCounts" && placar) {
    const quantidade = contarPlacar(sheet, placar);
    return jsonResponse({
      placar,
      quantidade,
      disponivel: quantidade < LIMITE_POR_PLACAR,
      limite: LIMITE_POR_PLACAR
    });
  }

  return jsonResponse({
    contagens: obterContagens(sheet),
    limite: LIMITE_POR_PLACAR
  });
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);

  try {
    const sheet = getSheet();
    const data = parseBody(e);

    if (data.action === "addComprovante") {
      return salvarComprovante(sheet, data);
    }

    const apostaId = String(data.apostaId || Utilities.getUuid()).trim();
    const nome = String(data.nome || "").trim();
    const telefone = String(data.telefone || "").trim();
    const placar = normalizarPlacar(data.placar || data.resultado || "");
    const golsBrasil = Number(data.brasil);
    const golsMarrocos = Number(data.marrocos);

    if (!nome) {
      return jsonResponse({ success: false, status: "error", message: "Nome obrigatório." });
    }

    if (!telefone) {
      return jsonResponse({ success: false, status: "error", message: "Telefone obrigatório." });
    }

    if (!placar || Number.isNaN(golsBrasil) || Number.isNaN(golsMarrocos)) {
      return jsonResponse({ success: false, status: "error", message: "Placar inválido." });
    }

    const quantidade = contarPlacar(sheet, placar);
    if (quantidade >= LIMITE_POR_PLACAR) {
      return jsonResponse({
        success: false,
        status: "error",
        message: `O placar ${placar} já possui ${LIMITE_POR_PLACAR} apostas.`
      });
    }

    sheet.appendRow([
      apostaId,
      new Date(),
      nome,
      telefone,
      placar,
      golsBrasil,
      golsMarrocos,
      Number(data.valor || VALOR_APOSTA),
      Number(data.percentualPremioApostador || PERCENTUAL_PREMIO_APOSTADOR),
      Number(data.percentualBanca || PERCENTUAL_BANCA),
      "",
      "Aguardando pagamento"
    ]);

    return jsonResponse({
      success: true,
      status: "success",
      message: "Aposta registrada com sucesso.",
      apostaId,
      placar,
      quantidade: quantidade + 1,
      limite: LIMITE_POR_PLACAR
    });
  } catch (error) {
    return jsonResponse({
      success: false,
      status: "error",
      message: error.message
    });
  } finally {
    lock.releaseLock();
  }
}

function salvarComprovante(sheet, data) {
  const apostaId = String(data.apostaId || "").trim();
  const fileName = String(data.fileName || "comprovante").trim();
  const mimeType = String(data.mimeType || "application/octet-stream").trim();
  const fileBase64 = String(data.fileBase64 || "").trim();

  if (!apostaId) {
    return jsonResponse({ success: false, status: "error", message: "ID da aposta obrigatório." });
  }

  if (!fileBase64) {
    return jsonResponse({ success: false, status: "error", message: "Arquivo do comprovante não enviado." });
  }

  const folder = getComprovantesFolder();
  const bytes = Utilities.base64Decode(fileBase64);
  const safeName = `${apostaId}-${fileName}`.replace(/[\\/:*?"<>|]/g, "-");
  const blob = Utilities.newBlob(bytes, mimeType, safeName);
  const file = folder.createFile(blob);
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);

  const row = encontrarLinhaPorApostaId(sheet, apostaId);
  if (row) {
    sheet.getRange(row, 11).setValue(file.getUrl());
    sheet.getRange(row, 12).setValue("Comprovante enviado");
  } else {
    sheet.appendRow([
      apostaId,
      new Date(),
      String(data.nome || ""),
      String(data.telefone || ""),
      normalizarPlacar(data.placar || ""),
      "",
      "",
      "",
      "",
      "",
      file.getUrl(),
      "Comprovante sem aposta localizada"
    ]);
  }

  return jsonResponse({
    success: true,
    status: "success",
    message: "Comprovante enviado com sucesso.",
    comprovanteUrl: file.getUrl()
  });
}

function parseBody(e) {
  if (e && e.parameter && Object.keys(e.parameter).length > 0) {
    return e.parameter;
  }

  if (!e || !e.postData || !e.postData.contents) return {};

  try {
    return JSON.parse(e.postData.contents);
  } catch (error) {
    const params = {};
    e.postData.contents.split("&").forEach((pair) => {
      const parts = pair.split("=");
      if (parts[0]) {
        const key = decodeURIComponent(parts[0].replace(/\+/g, " "));
        const value = decodeURIComponent((parts[1] || "").replace(/\+/g, " "));
        params[key] = value;
      }
    });
    return params;
  }
}

function getSheet() {
  const spreadsheet = SPREADSHEET_ID
    ? SpreadsheetApp.openById(SPREADSHEET_ID)
    : SpreadsheetApp.getActiveSpreadsheet();

  if (!spreadsheet) {
    throw new Error("Planilha não encontrada. Cole este código no Apps Script vinculado à planilha ou preencha SPREADSHEET_ID.");
  }

  let sheet = spreadsheet.getSheetByName(SHEET_NAME);

  if (!sheet) {
    sheet = spreadsheet.insertSheet(SHEET_NAME);
  }

  garantirCabecalho(sheet);
  return sheet;
}

function garantirCabecalho(sheet) {
  const primeiraLinha = sheet.getRange(1, 1, 1, HEADERS.length).getValues()[0];
  const precisaCabecalho = HEADERS.some((header, index) => primeiraLinha[index] !== header);

  if (precisaCabecalho) {
    sheet.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]);
    sheet.setFrozenRows(1);
  }
}

function obterContagens(sheet) {
  const contagens = {};
  const lastRow = sheet.getLastRow();

  if (lastRow < 2) return contagens;

  const placares = sheet.getRange(2, 5, lastRow - 1, 1).getValues();
  placares.forEach(([valor]) => {
    const placar = normalizarPlacar(valor);
    if (!placar) return;
    contagens[placar] = (contagens[placar] || 0) + 1;
  });

  return contagens;
}

function encontrarLinhaPorApostaId(sheet, apostaId) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return 0;

  const ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
  const index = ids.findIndex(([id]) => String(id) === String(apostaId));
  return index === -1 ? 0 : index + 2;
}

function getComprovantesFolder() {
  const folders = DriveApp.getFoldersByName(FOLDER_COMPROVANTES);
  if (folders.hasNext()) return folders.next();
  return DriveApp.createFolder(FOLDER_COMPROVANTES);
}

function contarPlacar(sheet, placarBuscado) {
  const contagens = obterContagens(sheet);
  return Number(contagens[normalizarPlacar(placarBuscado)] || 0);
}

function normalizarPlacar(valor) {
  if (valor === null || valor === undefined) return "";

  const texto = String(valor)
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/-/g, " x ")
    .replace(/\s*[x×]\s*/g, " x ");

  const match = texto.match(/^(\d{1,2}) x (\d{1,2})$/);
  if (!match) return "";

  return `${Number(match[1])} x ${Number(match[2])}`;
}

function jsonResponse(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}
