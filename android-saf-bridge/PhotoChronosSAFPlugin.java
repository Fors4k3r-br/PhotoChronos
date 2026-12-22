package br.com.photochronos.saf;

import android.content.ContentResolver;
import android.content.ClipData;
import android.Manifest;
import android.os.Build;
import android.provider.MediaStore;
import android.app.Activity;
import androidx.activity.result.ActivityResult;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.DocumentsContract;
import android.provider.OpenableColumns;
import android.util.Base64;
import androidx.documentfile.provider.DocumentFile;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.PermissionState;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import android.view.WindowManager;

@CapacitorPlugin(name = "PhotoChronosSAF", permissions = {
    @Permission(alias = "mediaLocation", strings = { Manifest.permission.ACCESS_MEDIA_LOCATION }),
    @Permission(alias = "mediaImages", strings = { Manifest.permission.READ_MEDIA_IMAGES }),
    @Permission(alias = "mediaVisualSelected", strings = { "android.permission.READ_MEDIA_VISUAL_USER_SELECTED" }),
    @Permission(alias = "legacyStorage", strings = { Manifest.permission.READ_EXTERNAL_STORAGE })
})
public class PhotoChronosSAFPlugin extends Plugin {

    private static final int MAX_STREAM_CHUNK_BYTES = 256 * 1024;
    private final Map<String, WriteSession> writeSessions = new HashMap<>();
    private final Map<String, InputStream> readSessions = new HashMap<>();
    private final Map<String, File> stagedMediaFiles = new HashMap<>();

    private static final class WriteSession {
        final OutputStream output;
        final DocumentFile target;
        final String displayName;
        final long expectedBytes;
        long bytesWritten = 0L;
        boolean closed = false;
        WriteSession(OutputStream output, DocumentFile target, String displayName, long expectedBytes) {
            this.output = output;
            this.target = target;
            this.displayName = displayName;
            this.expectedBytes = expectedBytes;
        }
    }


    @PluginMethod
    public void createDiagnosticDocument(PluginCall call) {
        String filename = call.getString("filename", "PhotoChronos_diagnostico.json");
        String mimeType = call.getString("mimeType", "application/json");
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType(mimeType);
        intent.putExtra(Intent.EXTRA_TITLE, filename);
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        startActivityForResult(call, intent, "createDiagnosticDocumentResult");
    }

    @ActivityCallback
    private void createDiagnosticDocumentResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result == null || result.getResultCode() != Activity.RESULT_OK || result.getData() == null
            || result.getData().getData() == null) {
            JSObject cancelled = new JSObject();
            cancelled.put("cancelled", true);
            call.resolve(cancelled);
            return;
        }
        Uri uri = result.getData().getData();
        JSObject ret = new JSObject();
        ret.put("uri", uri.toString());
        ret.put("saved", false);
        call.resolve(ret);
    }

    @PluginMethod
    public void saveCsv(PluginCall call) {
        String filename = call.getString("filename", "relatorio_photochronos.csv");
        String content = call.getString("content");
        if (content == null) {
            call.reject("Conteúdo do relatório CSV ausente");
            return;
        }
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("text/csv");
        intent.putExtra(Intent.EXTRA_TITLE, filename);
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        startActivityForResult(call, intent, "saveCsvResult");
    }

    @ActivityCallback
    private void saveCsvResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result == null || result.getResultCode() != Activity.RESULT_OK || result.getData() == null
            || result.getData().getData() == null) {
            JSObject cancelled = new JSObject();
            cancelled.put("cancelled", true);
            call.resolve(cancelled);
            return;
        }
        String content = call.getString("content");
        if (content == null) {
            call.reject("Conteúdo do relatório CSV indisponível");
            return;
        }
        Uri uri = result.getData().getData();
        try (OutputStream output = getContext().getContentResolver().openOutputStream(uri, "w")) {
            if (output == null) throw new IllegalStateException("Não foi possível abrir o destino escolhido");
            output.write(content.getBytes(java.nio.charset.StandardCharsets.UTF_8));
            output.flush();
            JSObject ret = new JSObject();
            ret.put("saved", true);
            ret.put("uri", uri.toString());
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Falha ao salvar o relatório CSV: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void pickMedia(PluginCall call) {
        final Intent intent;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            // Abre o seletor nativo de fotos do Android (Photo Picker), sem
            // encaminhar o usuário ao DocumentsUI/gerenciador de arquivos.
            // O Photo Picker concede leitura das URIs selecionadas; a gravação
            // dos originais continua dependendo de uma autorização SAF própria.
            intent = new Intent(MediaStore.ACTION_PICK_IMAGES);
            intent.setType("image/*");
            intent.putExtra(MediaStore.EXTRA_PICK_IMAGES_MAX, 100);
        } else {
            // Compatibilidade para Androids anteriores ao Photo Picker.
            intent = new Intent(Intent.ACTION_GET_CONTENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            intent.setType("image/*");
            intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        }
        // O Photo Picker redige GPS por padrão. Esta opção solicita que o
        // sistema apresente/considere o compartilhamento dos metadados de
        // localização com o app; a decisão final continua sendo do usuário.
        // String literal mantém compatibilidade de compilação com SDKs antigos.
        intent.putExtra("android.provider.extra.REQUEST_LOCATION_METADATA_ACCESS", true);
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        startActivityForResult(call, intent, "mediaPickerResult");
    }

    @ActivityCallback
    private void mediaPickerResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result == null || result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            JSObject cancelled = new JSObject();
            cancelled.put("cancelled", true);
            call.resolve(cancelled);
            return;
        }

        Intent data = result.getData();
        java.util.List<Uri> uris = new java.util.ArrayList<>();
        ClipData clip = data.getClipData();
        if (clip != null) {
            for (int i = 0; i < clip.getItemCount(); i++) {
                Uri uri = clip.getItemAt(i).getUri();
                if (uri != null) uris.add(uri);
            }
        } else if (data.getData() != null) {
            uris.add(data.getData());
        }

        int grantedFlags = data.getFlags() & (Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        com.getcapacitor.JSArray files = new com.getcapacitor.JSArray();
        for (Uri uri : uris) {
            try {
                if ((grantedFlags & Intent.FLAG_GRANT_READ_URI_PERMISSION) != 0) {
                    try {
                        getContext().getContentResolver().takePersistableUriPermission(uri, grantedFlags);
                    } catch (SecurityException ignored) {
                        // Alguns provedores oferecem apenas uma concessão temporária; a leitura abaixo
                        // ainda ocorre durante a atividade do seletor e a URI é devolvida para o bridge.
                    }
                }

                String displayName = "foto";
                long size = -1L;
                long lastModified = 0L;
                String mimeType = getContext().getContentResolver().getType(uri);
                try (Cursor cursor = getContext().getContentResolver().query(
                        uri, new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE}, null, null, null)) {
                    if (cursor != null && cursor.moveToFirst()) {
                        int nameIndex = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                        if (nameIndex >= 0 && !cursor.isNull(nameIndex)) displayName = cursor.getString(nameIndex);
                        int sizeIndex = cursor.getColumnIndex(OpenableColumns.SIZE);
                        if (sizeIndex >= 0 && !cursor.isNull(sizeIndex)) size = cursor.getLong(sizeIndex);
                    }
                } catch (Exception ignored) {}
                try (Cursor cursor = getContext().getContentResolver().query(
                        uri, new String[]{DocumentsContract.Document.COLUMN_LAST_MODIFIED}, null, null, null)) {
                    if (cursor != null && cursor.moveToFirst()) {
                        int index = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_LAST_MODIFIED);
                        if (index >= 0 && !cursor.isNull(index)) lastModified = cursor.getLong(index);
                    }
                } catch (Exception ignored) {}

                JSObject row = new JSObject();
                row.put("safUri", uri.toString());
                row.put("name", displayName);
                row.put("size", size);
                row.put("lastModified", lastModified);
                row.put("mimeType", mimeType != null ? mimeType : "application/octet-stream");
                row.put("canWrite", (grantedFlags & Intent.FLAG_GRANT_WRITE_URI_PERMISSION) != 0);
                files.put(row);
            } catch (Exception error) {
                android.util.Log.e("PhotoChronosSAF", "Falha ao obter metadados da mídia: " + uri, error);
            }
        }
        JSObject response = new JSObject();
        response.put("files", files);
        call.resolve(response);
    }

    // Prova controlada: materializa a URI selecionada em arquivo privado antes
    // de entregá-la ao WebView. O original nunca é alterado nesta etapa.
    @PluginMethod
    public void stageMediaToCache(PluginCall call) {
        String uriStr = call.getString("uri");
        String displayName = call.getString("name", "foto");
        if (uriStr == null || uriStr.isEmpty()) {
            call.reject("URI inválida para cópia temporária");
            return;
        }
        Uri uri = Uri.parse(uriStr);
        File directory = new File(getContext().getCacheDir(), "photochronos-gallery-stage");
        File target = null;
        try {
            if (!directory.exists() && !directory.mkdirs()) {
                throw new IllegalStateException("Não foi possível criar a pasta temporária privada");
            }
            File[] staleFiles = directory.listFiles();
            if (staleFiles != null) {
                long staleBefore = System.currentTimeMillis() - 24L * 60L * 60L * 1000L;
                for (File stale : staleFiles) {
                    if (stale.isFile() && stale.lastModified() < staleBefore) stale.delete();
                }
            }
            target = new File(directory, UUID.randomUUID().toString() + ".tmp");
            Uri readUri = uri;
            boolean mediaLocationGranted = Build.VERSION.SDK_INT < Build.VERSION_CODES.Q
                || getPermissionState("mediaLocation") == PermissionState.GRANTED;
            String route = "provider-uri";
            String uriPath = uri.getPath() != null ? uri.getPath() : "";
            boolean photoPickerUri = uriPath.startsWith("/picker/")
                || (uri.getAuthority() != null && uri.getAuthority().toLowerCase(java.util.Locale.ROOT).contains("photopicker"));
            boolean pickerLocationMetadataRequested = photoPickerUri;
            if (photoPickerUri) {
                // A URI /picker/ já é a URI especial do Photo Picker. Não usar
                // setRequireOriginal() nem MediaStore.getMediaUri() nela: o Android
                // documenta que a localização só é compartilhada quando solicitada
                // no Intent e permitida pelo usuário no próprio seletor.
                route = "photo-picker-uri-location-metadata-requested";
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                    && ContentResolver.SCHEME_CONTENT.equals(uri.getScheme())) {
                if (MediaStore.AUTHORITY.equals(uri.getAuthority())) {
                    route = mediaLocationGranted ? "mediastore-require-original" : "mediastore-without-original-permission";
                    if (mediaLocationGranted) readUri = MediaStore.setRequireOriginal(uri);
                } else {
                    try {
                        Uri mediaUri = MediaStore.getMediaUri(getContext(), uri);
                        if (mediaUri != null) {
                            route = mediaLocationGranted ? "document-converted-to-mediastore-require-original" : "document-converted-to-mediastore-without-original-permission";
                            if (mediaLocationGranted) readUri = MediaStore.setRequireOriginal(mediaUri);
                            else readUri = mediaUri;
                        }
                    } catch (Exception conversionError) {
                        route = "provider-uri-conversion-unavailable:" + conversionError.getClass().getSimpleName();
                    }
                }
            }
            ContentResolver resolver = getContext().getContentResolver();
            InputStream input;
            try {
                input = resolver.openInputStream(readUri);
            } catch (SecurityException | UnsupportedOperationException denied) {
                if (readUri.equals(uri)) throw denied;
                route += ":fallback-normal-uri";
                input = resolver.openInputStream(uri);
            }
            if (input == null) throw new IllegalStateException("O provedor não abriu a foto selecionada");
            long copied = 0L;
            try (InputStream in = input; FileOutputStream out = new FileOutputStream(target)) {
                byte[] buffer = new byte[64 * 1024];
                int count;
                while ((count = in.read(buffer)) != -1) {
                    out.write(buffer, 0, count);
                    copied += count;
                }
                out.getFD().sync();
            }
            if (copied <= 0L) throw new IllegalStateException("A cópia temporária ficou vazia");
            String tempId = UUID.randomUUID().toString();
            synchronized (stagedMediaFiles) { stagedMediaFiles.put(tempId, target); }
            android.util.Log.i("PhotoChronosStage", "Cópia temporária concluída: bytes=" + copied
                + ", route=" + route + ", mediaLocationPermission=" + mediaLocationGranted
                + ", photoPickerUri=" + photoPickerUri
                + ", pickerLocationMetadataRequested=" + pickerLocationMetadataRequested);
            JSObject ret = new JSObject();
            ret.put("tempId", tempId);
            ret.put("size", copied);
            ret.put("name", displayName);
            String mimeType = resolver.getType(uri);
            ret.put("mimeType", mimeType != null ? mimeType : "application/octet-stream");
            ret.put("lastModified", target.lastModified());
            ret.put("readRoute", route);
            ret.put("mediaLocationPermission", mediaLocationGranted);
            ret.put("photoPickerUri", photoPickerUri);
            ret.put("pickerLocationMetadataRequested", pickerLocationMetadataRequested);
            call.resolve(ret);
        } catch (Exception e) {
            if (target != null && target.exists()) target.delete();
            android.util.Log.e("PhotoChronosStage", "Falha ao copiar URI para cache privado", e);
            call.reject("Falha na cópia temporária nativa: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void beginReadStagedFile(PluginCall call) {
        String tempId = call.getString("tempId");
        File file;
        synchronized (stagedMediaFiles) { file = stagedMediaFiles.get(tempId); }
        if (file == null || !file.isFile()) {
            call.reject("Arquivo temporário nativo não encontrado");
            return;
        }
        try {
            String sessionId = UUID.randomUUID().toString();
            synchronized (readSessions) { readSessions.put(sessionId, new FileInputStream(file)); }
            JSObject ret = new JSObject();
            ret.put("sessionId", sessionId);
            ret.put("size", file.length());
            ret.put("lastModified", file.lastModified());
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Não foi possível abrir a cópia temporária nativa: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void deleteStagedFile(PluginCall call) {
        String tempId = call.getString("tempId");
        File file;
        synchronized (stagedMediaFiles) { file = stagedMediaFiles.remove(tempId); }
        boolean deleted = file == null || !file.exists() || file.delete();
        JSObject ret = new JSObject();
        ret.put("ok", deleted);
        call.resolve(ret);
    }

    @PluginMethod
    public void pickDirectory(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION
            | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
            | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
            | Intent.FLAG_GRANT_PREFIX_URI_PERMISSION);
        startActivityForResult(call, intent, "directoryPickerResult");
    }

    @ActivityCallback
    private void directoryPickerResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result == null || result.getResultCode() != Activity.RESULT_OK || result.getData() == null
            || result.getData().getData() == null) {
            call.resolve();
            return;
        }
        Intent data = result.getData();
        Uri treeUri = data.getData();
        int flags = data.getFlags() & (Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        try {
            getContext().getContentResolver().takePersistableUriPermission(treeUri, flags);
        } catch (SecurityException ignored) {
            // Alguns provedores não oferecem permissão persistente; a permissão desta sessão ainda pode valer.
        }
        DocumentFile directory = DocumentFile.fromTreeUri(getContext(), treeUri);
        JSObject ret = new JSObject();
        ret.put("uri", treeUri.toString());
        ret.put("name", directory != null && directory.getName() != null ? directory.getName() : "Pasta escolhida");
        call.resolve(ret);
    }

    @PluginMethod
    public void listFiles(PluginCall call) {
        String treeUriStr = call.getString("treeUri");
        boolean recursive = call.getBoolean("recursive", false);
        if (treeUriStr == null || treeUriStr.isEmpty()) {
            call.reject("URI da pasta ausente");
            return;
        }
        try {
            DocumentFile root = DocumentFile.fromTreeUri(getContext(), Uri.parse(treeUriStr));
            if (root == null || !root.canRead()) {
                call.reject("Não foi possível ler a pasta selecionada");
                return;
            }
            JSObject ret = new JSObject();
            com.getcapacitor.JSArray files = new com.getcapacitor.JSArray();
            collectTreeFiles(root, "", recursive, files);
            ret.put("files", files);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Erro ao listar arquivos da pasta SAF: " + e.getMessage(), e);
        }
    }

    private void collectTreeFiles(DocumentFile directory, String prefix, boolean recursive,
                                  com.getcapacitor.JSArray output) throws Exception {
        for (DocumentFile child : directory.listFiles()) {
            String name = child.getName() != null ? child.getName() : "";
            if (child.isDirectory()) {
                if (recursive) collectTreeFiles(child, prefix.isEmpty() ? name : prefix + "/" + name, true, output);
                continue;
            }
            if (!child.isFile() || !isSupportedPhotoName(name)) continue;
            JSObject row = new JSObject();
            row.put("uri", child.getUri().toString());
            row.put("name", name);
            row.put("relativePath", prefix.isEmpty() ? name : prefix + "/" + name);
            row.put("size", child.length());
            row.put("lastModified", child.lastModified());
            row.put("mimeType", child.getType() != null ? child.getType() : "application/octet-stream");
            output.put(row);
        }
    }

    private boolean isSupportedPhotoName(String name) {
        String lower = name.toLowerCase(java.util.Locale.ROOT);
        return lower.endsWith(".jpg") || lower.endsWith(".jpeg") || lower.endsWith(".png")
            || lower.endsWith(".heic") || lower.endsWith(".heif") || lower.endsWith(".tif")
            || lower.endsWith(".tiff") || lower.endsWith(".webp");
    }

    @PluginMethod
    public void ensureWritePermission(PluginCall call) {
        String uriStr = call.getString("uri");
        if (uriStr == null || uriStr.isEmpty()) {
            call.reject("URI inválido");
            return;
        }
        Uri uri = Uri.parse(uriStr);
        try {
            int flags = Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION;
            getContext().getContentResolver().takePersistableUriPermission(uri, flags);
        } catch (SecurityException ignored) {
        }
        if (DocumentsContract.isTreeUri(uri)) {
            DocumentFile tree = DocumentFile.fromTreeUri(getContext(), uri);
            JSObject ret = new JSObject();
            ret.put("granted", tree != null && tree.canWrite());
            call.resolve(ret);
            return;
        }
        try (ParcelFileDescriptor pfd = getContext().getContentResolver().openFileDescriptor(uri, "rw")) {
            JSObject ret = new JSObject();
            ret.put("granted", pfd != null);
            call.resolve(ret);
        } catch (Exception e) {
            JSObject ret = new JSObject();
            ret.put("granted", false);
            ret.put("error", e.getMessage());
            call.resolve(ret);
        }
    }

    @PluginMethod
    public void getMediaReadPermissions(PluginCall call) {
        int sdk = Build.VERSION.SDK_INT;
        JSObject result = new JSObject();
        boolean full = sdk >= 33
            ? getPermissionState("mediaImages") == PermissionState.GRANTED
            : sdk < 23 || getPermissionState("legacyStorage") == PermissionState.GRANTED;
        boolean selected = sdk >= 34 && getPermissionState("mediaVisualSelected") == PermissionState.GRANTED;
        result.put("required", sdk >= 23);
        result.put("fullAccess", full);
        result.put("selectedAccess", selected);
        result.put("granted", full || selected);
        result.put("apiLevel", sdk);
        call.resolve(result);
    }

    @PluginMethod
    public void requestMediaReadPermissions(PluginCall call) {
        int sdk = Build.VERSION.SDK_INT;
        if (sdk < 23) {
            JSObject result = new JSObject(); result.put("required", false); result.put("granted", true); call.resolve(result); return;
        }
        if (sdk >= 34) {
            boolean full = getPermissionState("mediaImages") == PermissionState.GRANTED;
            boolean selected = getPermissionState("mediaVisualSelected") == PermissionState.GRANTED;
            if (full || selected) {
                JSObject result = new JSObject(); result.put("required", true); result.put("granted", true);
                result.put("fullAccess", full); result.put("selectedAccess", selected); result.put("apiLevel", sdk); call.resolve(result); return;
            }
            requestPermissionForAliases(new String[] { "mediaImages", "mediaVisualSelected" }, call, "mediaReadPermissionsResult");
            return;
        }
        String alias = sdk >= 33 ? "mediaImages" : "legacyStorage";
        String permission = sdk >= 33 ? "mediaImages" : "legacyStorage";
        if (getPermissionState(permission) == PermissionState.GRANTED) {
            JSObject result = new JSObject(); result.put("required", true); result.put("granted", true); result.put("apiLevel", sdk); call.resolve(result); return;
        }
        requestPermissionForAlias(alias, call, "mediaReadPermissionsResult");
    }

    @PermissionCallback
    private void mediaReadPermissionsResult(PluginCall call) {
        int sdk = Build.VERSION.SDK_INT;
        boolean full = sdk >= 33
            ? getPermissionState("mediaImages") == PermissionState.GRANTED
            : getPermissionState("legacyStorage") == PermissionState.GRANTED;
        boolean selected = sdk >= 34 && getPermissionState("mediaVisualSelected") == PermissionState.GRANTED;
        JSObject result = new JSObject();
        result.put("required", true); result.put("granted", full || selected);
        result.put("fullAccess", full); result.put("selectedAccess", selected); result.put("apiLevel", sdk);
        call.resolve(result);
    }

    @PluginMethod
    public void getMediaLocationPermission(PluginCall call) {
        JSObject result = new JSObject();
        result.put("granted", Build.VERSION.SDK_INT < Build.VERSION_CODES.Q
            || getPermissionState("mediaLocation") == PermissionState.GRANTED);
        result.put("required", Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q);
        call.resolve(result);
    }

    @PluginMethod
    public void requestMediaLocationPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            JSObject result = new JSObject(); result.put("granted", true); result.put("required", false); call.resolve(result); return;
        }
        if (getPermissionState("mediaLocation") == PermissionState.GRANTED) {
            JSObject result = new JSObject(); result.put("granted", true); result.put("required", true); call.resolve(result); return;
        }
        requestPermissionForAlias("mediaLocation", call, "mediaLocationPermissionResult");
    }

    @PermissionCallback
    private void mediaLocationPermissionResult(PluginCall call) {
        JSObject result = new JSObject();
        result.put("granted", getPermissionState("mediaLocation") == PermissionState.GRANTED);
        result.put("required", Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q);
        call.resolve(result);
    }

    // Mantém um único InputStream aberto por sessão, evitando reler desde o início a cada bloco.
    @PluginMethod
    public void beginReadFile(PluginCall call) {
        String uriStr = call.getString("uri");
        if (uriStr == null || uriStr.isEmpty()) { call.reject("URI inválida para leitura SAF"); return; }
        Uri uri = Uri.parse(uriStr);
        Uri readUri = uri;
        String readRoute = "document-or-provider-uri";
        boolean mediaLocationGranted = Build.VERSION.SDK_INT < Build.VERSION_CODES.Q
            || getPermissionState("mediaLocation") == PermissionState.GRANTED;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && ContentResolver.SCHEME_CONTENT.equals(uri.getScheme())) {
                if (MediaStore.AUTHORITY.equals(uri.getAuthority())) {
                    readRoute = mediaLocationGranted ? "mediastore-require-original" : "mediastore-without-original-permission";
                    if (mediaLocationGranted) readUri = MediaStore.setRequireOriginal(uri);
                } else {
                    try {
                        Uri mediaUri = MediaStore.getMediaUri(getContext(), uri);
                        if (mediaUri != null) {
                            readRoute = mediaLocationGranted ? "document-converted-to-mediastore-require-original" : "document-converted-to-mediastore-without-original-permission";
                            if (mediaLocationGranted) readUri = MediaStore.setRequireOriginal(mediaUri);
                            else readUri = mediaUri;
                        }
                    } catch (Exception conversionError) {
                        readRoute = "document-uri-conversion-unavailable:" + conversionError.getClass().getSimpleName();
                    }
                }
            }
            InputStream input;
            try {
                input = getContext().getContentResolver().openInputStream(readUri);
            } catch (SecurityException | UnsupportedOperationException originalAccessDenied) {
                if (readUri.equals(uri)) throw originalAccessDenied;
                android.util.Log.w("PhotoChronosGPS", "Acesso ao original negado; tentando leitura normal para permitir diagnóstico/proteção GPS.", originalAccessDenied);
                readRoute = readRoute + ":fallback-normal-uri";
                input = getContext().getContentResolver().openInputStream(uri);
            }
            android.util.Log.i("PhotoChronosGPS", "Leitura de mídia: scheme=" + uri.getScheme()
                + ", authority=" + uri.getAuthority() + ", route=" + readRoute
                + ", mediaLocationPermission=" + mediaLocationGranted);
            if (input == null) throw new IllegalStateException("Não foi possível abrir o arquivo para leitura");
            String sessionId = UUID.randomUUID().toString();
            synchronized (readSessions) { readSessions.put(sessionId, input); }
            long lastMod = 0L;
            long fileSize = -1L;
            try (Cursor c = getContext().getContentResolver().query(uri, new String[]{DocumentsContract.Document.COLUMN_LAST_MODIFIED, DocumentsContract.Document.COLUMN_SIZE}, null, null, null)) {
                if (c != null && c.moveToFirst()) {
                    int idx = c.getColumnIndex(DocumentsContract.Document.COLUMN_LAST_MODIFIED);
                    if (idx >= 0 && !c.isNull(idx)) lastMod = c.getLong(idx);
                    int sizeIdx = c.getColumnIndex(DocumentsContract.Document.COLUMN_SIZE);
                    if (sizeIdx >= 0 && !c.isNull(sizeIdx)) fileSize = c.getLong(sizeIdx);
                }
            } catch (Exception ignored) {
                // Metadados opcionais; a leitura do conteúdo continua válida.
            }
            JSObject ret = new JSObject(); ret.put("sessionId", sessionId); ret.put("lastModified", lastMod); ret.put("size", fileSize); call.resolve(ret);
        } catch (Exception e) { call.reject("Erro ao iniciar leitura SAF: " + e.getMessage(), e); }
    }

    @PluginMethod
    public void readFileChunk(PluginCall call) {
        String sessionId = call.getString("sessionId");
        int requested = call.getData().optInt("length", 256 * 1024);
        if (sessionId == null || requested <= 0) { call.reject("Parâmetros inválidos para leitura em blocos SAF"); return; }
        int length = Math.min(requested, MAX_STREAM_CHUNK_BYTES);
        try {
            InputStream input;
            synchronized (readSessions) { input = readSessions.get(sessionId); }
            if (input == null) throw new IllegalStateException("Sessão de leitura SAF não encontrada");
            byte[] buffer = new byte[length];
            int count = 0;
            while (count < length) {
                int n = input.read(buffer, count, length - count);
                if (n < 0) break;
                count += n;
            }
            byte[] actual = count == buffer.length ? buffer : java.util.Arrays.copyOf(buffer, count);
            JSObject ret = new JSObject();
            ret.put("base64", Base64.encodeToString(actual, Base64.NO_WRAP));
            ret.put("bytesRead", count);
            ret.put("eof", count < length);
            call.resolve(ret);
        } catch (Exception e) { call.reject("Erro ao ler bloco SAF: " + e.getMessage(), e); }
    }

    @PluginMethod
    public void finishReadFile(PluginCall call) {
        closeReadSession(call.getString("sessionId"));
        JSObject ret = new JSObject(); ret.put("ok", true); call.resolve(ret);
    }

    private void closeReadSession(String sessionId) {
        InputStream input;
        synchronized (readSessions) { input = readSessions.remove(sessionId); }
        if (input != null) { try { input.close(); } catch (Exception ignored) {} }
    }

    @PluginMethod
    public void beginWriteFile(PluginCall call) {
        String uriStr = call.getString("uri");
        long expectedBytes = call.getData().optLong("expectedBytes", -1L);
        if (uriStr == null || uriStr.isEmpty() || expectedBytes < 0) {
            call.reject("URI ou tamanho esperado inválido para gravação SAF");
            return;
        }
        try {
            OutputStream output = getContext().getContentResolver().openOutputStream(Uri.parse(uriStr), "rwt");
            if (output == null) throw new IllegalStateException("Não foi possível abrir o arquivo para gravação");
            String sessionId = UUID.randomUUID().toString();
            synchronized (writeSessions) { writeSessions.put(sessionId, new WriteSession(output, null, null, expectedBytes)); }
            JSObject ret = new JSObject();
            ret.put("sessionId", sessionId);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Erro ao iniciar gravação SAF: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void beginCopyToTree(PluginCall call) {
        String treeUriStr = call.getString("treeUri");
        String relativeFolder = call.getString("relativeFolder", "");
        String fileName = call.getString("fileName");
        String mimeType = call.getString("mimeType", "image/jpeg");
        long expectedBytes = call.getData().optLong("expectedBytes", -1L);
        DocumentFile target = null;
        try {
            if (treeUriStr == null || fileName == null || fileName.isEmpty() || expectedBytes < 0) throw new IllegalArgumentException("Parâmetros inválidos para cópia SAF");
            DocumentFile current = DocumentFile.fromTreeUri(getContext(), Uri.parse(treeUriStr));
            if (current == null || !current.canWrite()) throw new IllegalStateException("Pasta de destino sem permissão de gravação");
            for (String part : relativeFolder.split("/")) {
                if (part == null || part.isEmpty()) continue;
                DocumentFile sub = current.findFile(part);
                if (sub == null) sub = current.createDirectory(part);
                if (sub == null || !sub.isDirectory()) throw new IllegalStateException("Falha ao criar subpasta: " + part);
                current = sub;
            }
            String candidate = fileName;
            int dot = fileName.lastIndexOf('.');
            String stem = dot > 0 ? fileName.substring(0, dot) : fileName;
            String ext = dot > 0 ? fileName.substring(dot) : "";
            int idx = 2;
            while (current.findFile(candidate) != null && idx < 10000) candidate = stem + "_" + (idx++) + ext;
            if (current.findFile(candidate) != null) throw new IllegalStateException("Não foi possível encontrar um nome livre no destino");
            target = current.createFile(mimeType, candidate);
            if (target == null) throw new IllegalStateException("Falha ao criar arquivo no destino SAF");
            OutputStream output = getContext().getContentResolver().openOutputStream(target.getUri(), "rwt");
            if (output == null) throw new IllegalStateException("Não foi possível abrir a cópia para gravação");
            String sessionId = UUID.randomUUID().toString();
            synchronized (writeSessions) { writeSessions.put(sessionId, new WriteSession(output, target, candidate, expectedBytes)); }
            JSObject ret = new JSObject();
            ret.put("sessionId", sessionId);
            ret.put("uri", target.getUri().toString());
            ret.put("displayName", candidate);
            call.resolve(ret);
        } catch (Exception e) {
            if (target != null) { try { target.delete(); } catch (Exception ignored) {} }
            call.reject("Erro ao iniciar cópia via SAF: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void writeFileChunk(PluginCall call) {
        String sessionId = call.getString("sessionId");
        String b64 = call.getString("base64");
        if (sessionId == null || b64 == null) { call.reject("Parâmetros inválidos para bloco de gravação"); return; }
        try {
            byte[] bytes = Base64.decode(b64, Base64.DEFAULT);
            if (bytes.length > MAX_STREAM_CHUNK_BYTES) throw new IllegalArgumentException("Bloco de gravação excede o limite permitido");
            WriteSession session;
            synchronized (writeSessions) { session = writeSessions.get(sessionId); }
            if (session == null) throw new IllegalStateException("Sessão de gravação SAF não encontrada");
            long total;
            synchronized (session) {
                if (session.closed) throw new IllegalStateException("Sessão de gravação SAF já encerrada");
                if (session.bytesWritten + bytes.length > session.expectedBytes) throw new IllegalStateException("Bloco excede o tamanho total esperado da gravação");
                session.output.write(bytes);
                session.bytesWritten += bytes.length;
                total = session.bytesWritten;
            }
            JSObject ret = new JSObject(); ret.put("ok", true); ret.put("bytesWritten", bytes.length); ret.put("totalBytesWritten", total); call.resolve(ret);
        } catch (Exception e) { call.reject("Erro ao gravar bloco SAF: " + e.getMessage(), e); }
    }

    @PluginMethod
    public void finishWriteFile(PluginCall call) {
        finishWriteSession(call, false);
    }

    @PluginMethod
    public void finishCopyToTree(PluginCall call) {
        finishWriteSession(call, true);
    }

    private void finishWriteSession(PluginCall call, boolean includeTarget) {
        String sessionId = call.getString("sessionId");
        WriteSession session;
        synchronized (writeSessions) { session = writeSessions.remove(sessionId); }
        if (session == null) { call.reject("Sessão de gravação SAF não encontrada"); return; }
        try {
            synchronized (session) {
                if (session.closed) throw new IllegalStateException("Sessão de gravação SAF já encerrada");
                if (session.bytesWritten != session.expectedBytes) throw new IllegalStateException("Gravação incompleta: esperado " + session.expectedBytes + " bytes, recebidos " + session.bytesWritten);
                session.output.flush();
                session.output.close();
                session.closed = true;
            }
            JSObject ret = new JSObject(); ret.put("ok", true);
            if (includeTarget && session.target != null) {
                ret.put("uri", session.target.getUri().toString());
                ret.put("displayName", session.displayName);
            }
            call.resolve(ret);
        } catch (Exception e) {
            try { session.output.close(); } catch (Exception ignored) {}
            if (session.target != null) { try { session.target.delete(); } catch (Exception ignored) {} }
            call.reject("Erro ao finalizar gravação SAF: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void abortWriteFile(PluginCall call) {
        String sessionId = call.getString("sessionId");
        WriteSession session;
        synchronized (writeSessions) { session = writeSessions.remove(sessionId); }
        if (session != null) {
            synchronized (session) {
                if (!session.closed) { try { session.output.close(); } catch (Exception ignored) {} session.closed = true; }
                if (session.target != null) { try { session.target.delete(); } catch (Exception ignored) {} }
            }
        }
        JSObject ret = new JSObject(); ret.put("ok", true); call.resolve(ret);
    }

    @PluginMethod
    public void readFileBase64(PluginCall call) {
        String uriStr = call.getString("uri");
        if (uriStr == null || uriStr.isEmpty()) {
            call.reject("URI inválido");
            return;
        }
        Uri uri = Uri.parse(uriStr);
        ContentResolver cr = getContext().getContentResolver();
        try (InputStream in = cr.openInputStream(uri)) {
            if (in == null) {
                call.reject("Não foi possível abrir o arquivo para leitura");
                return;
            }
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[16384];
            int n;
            while ((n = in.read(buf)) != -1) {
                out.write(buf, 0, n);
            }
            long lastMod = 0L;
            try (Cursor c = cr.query(uri, new String[]{DocumentsContract.Document.COLUMN_LAST_MODIFIED}, null, null, null)) {
                if (c != null && c.moveToFirst()) {
                    int idx = c.getColumnIndex(DocumentsContract.Document.COLUMN_LAST_MODIFIED);
                    if (idx >= 0 && !c.isNull(idx)) lastMod = c.getLong(idx);
                }
            }
            JSObject ret = new JSObject();
            ret.put("base64", Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP));
            ret.put("lastModified", lastMod);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Erro ao ler arquivo SAF: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void writeFileBase64(PluginCall call) {
        String uriStr = call.getString("uri");
        String b64 = call.getString("base64");
        if (uriStr == null || b64 == null) {
            call.reject("Parâmetros inválidos para gravação SAF");
            return;
        }
        Uri uri = Uri.parse(uriStr);
        byte[] bytes = Base64.decode(b64, Base64.DEFAULT);
        try (ParcelFileDescriptor pfd = getContext().getContentResolver().openFileDescriptor(uri, "rwt")) {
            if (pfd == null) {
                call.reject("Falha ao abrir descritor de gravação SAF");
                return;
            }
            try (FileOutputStream fos = new FileOutputStream(pfd.getFileDescriptor())) {
                fos.getChannel().truncate(0);
                fos.write(bytes);
                fos.flush();
            }
            JSObject ret = new JSObject();
            ret.put("ok", true);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Erro ao gravar arquivo SAF: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void writeCopyToTree(PluginCall call) {
        String treeUriStr = call.getString("treeUri");
        String relativeFolder = call.getString("relativeFolder", "");
        String fileName = call.getString("fileName");
        String mimeType = call.getString("mimeType", "image/jpeg");
        String b64 = call.getString("base64");
        if (treeUriStr == null || fileName == null || b64 == null) {
            call.reject("Parâmetros inválidos para copiar para pasta SAF");
            return;
        }
        DocumentFile createdTarget = null;
        try {
            DocumentFile current = DocumentFile.fromTreeUri(getContext(), Uri.parse(treeUriStr));
            if (current == null || !current.canWrite()) {
                call.reject("Pasta de destino sem permissão de gravação");
                return;
            }
            for (String part : relativeFolder.split("/")) {
                if (part == null || part.isEmpty()) continue;
                DocumentFile sub = current.findFile(part);
                if (sub == null) sub = current.createDirectory(part);
                if (sub == null) {
                    call.reject("Falha ao criar subpasta: " + part);
                    return;
                }
                current = sub;
            }
            String candidate = fileName;
            int dot = fileName.lastIndexOf('.');
            String stem = dot > 0 ? fileName.substring(0, dot) : fileName;
            String ext = dot > 0 ? fileName.substring(dot) : "";
            int idx = 2;
            while (current.findFile(candidate) != null && idx < 10000) {
                candidate = stem + "_" + idx + ext;
                idx++;
            }
            createdTarget = current.createFile(mimeType, candidate);
            if (createdTarget == null) {
                call.reject("Falha ao criar arquivo na pasta de destino");
                return;
            }
            byte[] bytes = Base64.decode(b64, Base64.DEFAULT);
            try (var out = getContext().getContentResolver().openOutputStream(createdTarget.getUri(), "rwt")) {
                if (out == null) throw new IllegalStateException("Falha ao abrir fluxo de saída");
                out.write(bytes);
                out.flush();
            }
            JSObject ret = new JSObject();
            ret.put("ok", true);
            ret.put("uri", createdTarget.getUri().toString());
            ret.put("displayName", createdTarget.getName() != null ? createdTarget.getName() : candidate);
            call.resolve(ret);
        } catch (Exception e) {
            String cleanupError = "";
            if (createdTarget != null) {
                try {
                    if (!createdTarget.delete()) cleanupError = " Não foi possível remover o arquivo incompleto criado no destino.";
                } catch (Exception cleanup) {
                    cleanupError = " Não foi possível remover o arquivo incompleto: " + cleanup.getMessage();
                }
            }
            call.reject("Erro ao salvar cópia via SAF: " + e.getMessage() + cleanupError, e);
        }
    }

    @PluginMethod
    public void deleteUri(PluginCall call) {
        String uriStr = call.getString("uri");
        if (uriStr == null) {
            call.reject("URI ausente");
            return;
        }
        try {
            boolean ok = DocumentsContract.deleteDocument(getContext().getContentResolver(), Uri.parse(uriStr));
            JSObject ret = new JSObject();
            ret.put("ok", ok);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Falha ao remover arquivo temporário SAF: " + e.getMessage(), e);
        }
    }

@PluginMethod
    public void setKeepScreenOn(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        Activity activity = getActivity();
        if (activity == null) {
            JSObject ret = new JSObject();
            ret.put("ok", false);
            call.resolve(ret);
            return;
        }
        activity.runOnUiThread(() -> {
            if (enabled) {
                activity.getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            } else {
                activity.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            }
        });
        JSObject ret = new JSObject();
        ret.put("ok", true);
        ret.put("enabled", enabled);
        call.resolve(ret);
    }    

    @Override
    protected void handleOnDestroy() {
        synchronized (readSessions) {
            for (InputStream input : readSessions.values()) { try { input.close(); } catch (Exception ignored) {} }
            readSessions.clear();
        }
        synchronized (writeSessions) {
            for (WriteSession session : writeSessions.values()) {
                synchronized (session) {
                    if (!session.closed) { try { session.output.close(); } catch (Exception ignored) {} session.closed = true; }
                    if (session.target != null) { try { session.target.delete(); } catch (Exception ignored) {} }
                }
            }
            writeSessions.clear();
        }
        super.handleOnDestroy();
    }

}
