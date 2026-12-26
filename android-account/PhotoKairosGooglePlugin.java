package br.com.photokairos.account;

import android.app.Activity;
import androidx.credentials.ClearCredentialStateRequest;
import androidx.credentials.Credential;
import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialManagerCallback;
import androidx.credentials.CustomCredential;
import androidx.credentials.GetCredentialRequest;
import androidx.credentials.GetCredentialResponse;
import androidx.credentials.exceptions.ClearCredentialException;
import androidx.credentials.exceptions.GetCredentialCancellationException;
import androidx.credentials.exceptions.GetCredentialException;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption;
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential;

@CapacitorPlugin(name = "PhotoKairosGoogle")
public class PhotoKairosGooglePlugin extends Plugin {
    @PluginMethod
    public void signIn(PluginCall call) {
        Activity activity = getActivity();
        activity.runOnUiThread(() -> {
            try {
                GetSignInWithGoogleOption option = new GetSignInWithGoogleOption.Builder(call.getString("clientId")).build();
                GetCredentialRequest request = new GetCredentialRequest.Builder().addCredentialOption(option).build();
                CredentialManager.create(activity).getCredentialAsync(activity, request, null, activity::runOnUiThread,
                    new CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
                        @Override public void onResult(GetCredentialResponse response) {
                            Credential credential = response.getCredential();
                            if (!(credential instanceof CustomCredential) ||
                                !GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL.equals(credential.getType())) {
                                call.reject("Credencial inesperada.");
                                return;
                            }
                            try {
                                GoogleIdTokenCredential google = GoogleIdTokenCredential.createFrom(credential.getData());
                                JSObject result = new JSObject();
                                result.put("idToken", google.getIdToken());
                                call.resolve(result);
                            } catch (Exception error) {
                                call.reject("Credencial inválida.");
                            }
                        }
                        @Override public void onError(GetCredentialException error) {
                            call.reject("Login interrompido.", error instanceof GetCredentialCancellationException
                                ? "CANCELLED" : "GOOGLE_ERROR");
                        }
                    });
            } catch (Exception error) {
                call.reject("Login indisponível.");
            }
        });
    }

    @PluginMethod
    public void signOut(PluginCall call) {
        Activity activity = getActivity();
        CredentialManager.create(activity).clearCredentialStateAsync(new ClearCredentialStateRequest(),
            null, activity::runOnUiThread, new CredentialManagerCallback<Void, ClearCredentialException>() {
                @Override public void onResult(Void result) { call.resolve(); }
                @Override public void onError(ClearCredentialException error) { call.reject("Falha ao sair do Google."); }
            });
    }
}
