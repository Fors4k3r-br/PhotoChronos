package br.com.photochronos.saf;

import android.content.ContentResolver;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.DocumentsContract;
import android.util.Base64;
import androidx.documentfile.provider.DocumentFile;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.FileOutputStream;
import java.io.InputStream;

@CapacitorPlugin(name = "PhotoChronosSAF")
public class PhotoChronosSAFPlugin extends Plugin {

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
            DocumentFile target = current.createFile(mimeType, candidate);
            if (target == null) {
                call.reject("Falha ao criar arquivo na pasta de destino");
                return;
            }
            byte[] bytes = Base64.decode(b64, Base64.DEFAULT);
            try (var out = getContext().getContentResolver().openOutputStream(target.getUri(), "rwt")) {
                if (out == null) {
                    call.reject("Falha ao abrir fluxo de saída");
                    return;
                }
                out.write(bytes);
                out.flush();
            }
            JSObject ret = new JSObject();
            ret.put("ok", true);
            ret.put("uri", target.getUri().toString());
            ret.put("displayName", target.getName() != null ? target.getName() : candidate);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Erro ao salvar cópia via SAF: " + e.getMessage(), e);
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
}
