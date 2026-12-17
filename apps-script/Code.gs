const MAX_IMAGE_BYTES = 6 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

function doPost(event) {
  const request = readRequest_(event);
  const nonce = request && typeof request.nonce === 'string' ? request.nonce : '';
  let response;

  try {
    const upload = uploadImage_(request);
    response = {
      type: 'drive-image-upload',
      nonce: nonce,
      ok: true,
      imageUrl: upload.imageUrl,
      fileId: upload.fileId,
    };
  } catch (error) {
    console.error('Drive image upload failed: ' + error.message);
    response = {
      type: 'drive-image-upload',
      nonce: nonce,
      ok: false,
      error: error.publicMessage || 'Não foi possível enviar a imagem para o Google Drive.',
    };
  }

  const message = JSON.stringify(response).replace(/</g, '\\u003c');
  return HtmlService.createHtmlOutput(
    '<!doctype html><meta charset="utf-8"><script>' +
    'window.top.postMessage(' + message + ',"*");' +
    '</script>',
  ).setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function readRequest_(event) {
  try {
    if (!event || !event.parameter || typeof event.parameter.payload !== 'string') {
      throw new Error('Missing upload payload.');
    }
    return JSON.parse(event.parameter.payload);
  } catch (error) {
    return {
      nonce: '',
      invalidRequest: true,
    };
  }
}

function uploadImage_(request) {
  if (!request || request.invalidRequest) {
    throw publicError_('Pedido de upload inválido.');
  }

  const properties = PropertiesService.getScriptProperties();
  const apiKey = properties.getProperty('FIREBASE_WEB_API_KEY');
  const developerUid = properties.getProperty('FIREBASE_DEVELOPER_UID');
  const folderId = properties.getProperty('DRIVE_FOLDER_ID');
  if (!apiKey || !developerUid || !folderId) {
    throw publicError_('A integração de imagens ainda não foi configurada.');
  }

  const purpose = request.purpose === 'trip-proof' ? 'trip-proof' : 'announcement';
  if (purpose === 'trip-proof') {
    verifyAuthenticatedUser_(request.idToken, apiKey);
  } else {
    verifyDeveloper_(request.idToken, apiKey, developerUid);
  }

  if (!ALLOWED_IMAGE_TYPES.includes(request.mimeType)) {
    throw publicError_('Envie uma imagem JPG, PNG, WebP ou GIF.');
  }
  if (typeof request.base64 !== 'string' || request.base64.length === 0 ||
      request.base64.length > Math.ceil(MAX_IMAGE_BYTES * 4 / 3) + 8) {
    throw publicError_('A imagem está vazia ou excede o limite de 6 MB.');
  }

  const bytes = Utilities.base64Decode(request.base64);
  if (bytes.length > MAX_IMAGE_BYTES) {
    throw publicError_('A imagem excede o limite de 6 MB.');
  }

  const originalName = typeof request.fileName === 'string' ? request.fileName : 'imagem';
  const routePrefix = purpose === 'trip-proof' && typeof request.route === 'string' && request.route
    ? request.route.replace(/[^\w.-]/g, '_').slice(0, 24) + '_'
    : '';
  const busPrefix = purpose === 'trip-proof' && typeof request.prefix === 'string' && request.prefix
    ? request.prefix.replace(/[^\w.-]/g, '').slice(0, 16) + '_'
    : '';
  const safeName = (routePrefix + busPrefix + originalName.replace(/[^\w.-]/g, '_')).slice(0, 100) || 'imagem';

  const targetFolderId = (purpose === 'trip-proof' && typeof request.targetFolderId === 'string' && /^[\w-]{10,120}$/.test(request.targetFolderId))
    ? request.targetFolderId
    : folderId;

  const file = DriveApp.getFolderById(targetFolderId).createFile(
    Utilities.newBlob(bytes, request.mimeType, safeName),
  );
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);

  return {
    fileId: file.getId(),
    imageUrl: 'https://drive.google.com/thumbnail?id=' + encodeURIComponent(file.getId()) + '&sz=w1600',
  };
}

function verifyAuthenticatedUser_(idToken, apiKey) {
  if (typeof idToken !== 'string' || idToken.length < 100) {
    throw publicError_('Entre na sua conta para enviar comprovantes.');
  }

  const response = UrlFetchApp.fetch(
    'https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' + encodeURIComponent(apiKey),
    {
      method: 'post',
      contentType: 'application/json',
      payload: JSON.stringify({ idToken: idToken }),
      muteHttpExceptions: true,
    },
  );

  if (response.getResponseCode() !== 200) {
    throw publicError_('Sua sessão expirou. Entre novamente e tente enviar a foto.');
  }

  const result = JSON.parse(response.getContentText());
  const user = result.users && result.users[0];
  if (!user || !user.localId) {
    throw publicError_('Não foi possível confirmar sua conta para envio.');
  }
  return user;
}

function verifyDeveloper_(idToken, apiKey, developerUid) {
  const user = verifyAuthenticatedUser_(idToken, apiKey);
  if (user.localId !== developerUid) {
    throw publicError_('Somente o desenvolvedor autorizado pode enviar imagens de comunicados.');
  }
}

function publicError_(message) {
  const error = new Error(message);
  error.publicMessage = message;
  return error;
}
