package com.repairshop.app

import android.accounts.Account
import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.view.WindowManager
import androidx.activity.result.ActivityResult
import androidx.browser.customtabs.CustomTabsIntent
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import com.google.android.gms.auth.GoogleAuthUtil
import com.google.android.gms.auth.UserRecoverableAuthException
import com.google.android.gms.auth.api.signin.GoogleSignIn
import com.google.android.gms.auth.api.signin.GoogleSignInOptions
import com.google.android.gms.common.ConnectionResult
import com.google.android.gms.common.GoogleApiAvailability
import com.google.android.gms.common.api.ApiException
import com.google.android.gms.common.api.Scope
import java.util.concurrent.Executors

@CapacitorPlugin(name = "RepairShopAuth")
class RepairShopAuthPlugin : Plugin() {

    private var pendingCustomTabsCall: PluginCall? = null
    private var pendingCallbackScheme: String? = null
    private var pendingRecoveryAccount: Account? = null
    private var pendingRecoveryIdToken: String? = null
    private var pendingRecoveryEmail: String = ""
    private var pendingRecoveryScopes: List<String> = emptyList()
    private val executor = Executors.newSingleThreadExecutor()

    @PluginMethod
    fun setRecentsPrivacy(call: PluginCall) {
        val hide = call.getBoolean("hide", false) ?: false
        val currentActivity = activity
        if (currentActivity == null) {
            call.resolve()
            return
        }
        currentActivity.runOnUiThread {
            if (hide) {
                currentActivity.window?.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
            } else {
                currentActivity.window?.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
            }
            call.resolve()
        }
    }

    @PluginMethod
    fun isGooglePlayServicesAvailable(call: PluginCall) {
        val apiAvailability = GoogleApiAvailability.getInstance()
        val statusCode = apiAvailability.isGooglePlayServicesAvailable(context)
        val available = statusCode == ConnectionResult.SUCCESS
        val ret = JSObject()
        ret.put("available", available)
        ret.put("statusCode", statusCode)
        ret.put("message", apiAvailability.getErrorString(statusCode))
        call.resolve(ret)
    }

    @PluginMethod
    fun signInWithGooglePlayServices(call: PluginCall) {
        val serverClientId = call.getString("serverClientId")?.trim().orEmpty()
        if (serverClientId.isEmpty()) {
            call.reject("Missing serverClientId for Google Play Services sign-in")
            return
        }

        val scopesArray = call.getArray("scopes")
        val requestedScopes = mutableListOf<Scope>()
        if (scopesArray != null) {
            for (i in 0 until scopesArray.length()) {
                val s = scopesArray.optString(i, "")
                if (s.isNotEmpty() && s != "openid" && s != "email" && s != "profile") {
                    requestedScopes.add(Scope(s))
                }
            }
        }

        val gsoBuilder = GoogleSignInOptions.Builder(GoogleSignInOptions.DEFAULT_SIGN_IN)
            .requestEmail()
            .requestIdToken(serverClientId)

        val loginHint = call.getString("loginHint")?.trim().orEmpty()
        if (loginHint.isNotEmpty()) {
            gsoBuilder.setAccountName(loginHint)
        }

        if (requestedScopes.isNotEmpty()) {
            gsoBuilder.requestScopes(requestedScopes[0], *requestedScopes.drop(1).toTypedArray())
        }

        val client = GoogleSignIn.getClient(activity, gsoBuilder.build())
        startActivityForResult(call, client.signInIntent, "handleGoogleSignInResult")
    }

    @ActivityCallback
    private fun handleGoogleSignInResult(call: PluginCall?, result: ActivityResult) {
        if (call == null) return
        if (result.resultCode != Activity.RESULT_OK && result.data == null) {
            call.reject("Google sign-in cancelled")
            return
        }
        try {
            val task = GoogleSignIn.getSignedInAccountFromIntent(result.data)
            val account = task.getResult(ApiException::class.java)
            val scopesArray = call.getArray("scopes")
            val oauthScopes = mutableListOf<String>()
            if (scopesArray != null) {
                for (i in 0 until scopesArray.length()) {
                    val s = scopesArray.optString(i, "")
                    if (s.startsWith("https://")) oauthScopes.add(s)
                }
            }

            val signedInAccount = account.account
            val idToken = account.idToken
            val email = account.email ?: ""

            executor.execute {
                var accessToken: String? = null
                if (oauthScopes.isNotEmpty() && signedInAccount != null) {
                    try {
                        val scopeStr = "oauth2:" + oauthScopes.joinToString(" ")
                        accessToken = GoogleAuthUtil.getToken(context, signedInAccount, scopeStr)
                    } catch (recoverable: UserRecoverableAuthException) {
                        val recoveryIntent = recoverable.intent
                        if (recoveryIntent != null) {
                            pendingRecoveryAccount = signedInAccount
                            pendingRecoveryIdToken = idToken
                            pendingRecoveryEmail = email
                            pendingRecoveryScopes = oauthScopes
                            activity.runOnUiThread {
                                startActivityForResult(call, recoveryIntent, "handleRecoveryAuthResult")
                            }
                            return@execute
                        }
                    } catch (_: Exception) {
                        // idToken can still be used when Drive OAuth consent is deferred
                    }
                }
                resolveSignInResult(call, idToken, accessToken ?: "", email)
            }
        } catch (e: ApiException) {
            call.reject("Google Sign-In failed (code=${e.statusCode}): ${e.localizedMessage}")
        }
    }

    @ActivityCallback
    private fun handleRecoveryAuthResult(call: PluginCall?, result: ActivityResult) {
        val account = pendingRecoveryAccount
        val idToken = pendingRecoveryIdToken
        val email = pendingRecoveryEmail
        val oauthScopes = pendingRecoveryScopes
        clearPendingRecovery()

        if (call == null) return
        if (result.resultCode != Activity.RESULT_OK || account == null || oauthScopes.isEmpty()) {
            resolveSignInResult(call, idToken, "", email)
            return
        }

        executor.execute {
            var accessToken = ""
            try {
                val scopeStr = "oauth2:" + oauthScopes.joinToString(" ")
                accessToken = GoogleAuthUtil.getToken(context, account, scopeStr)
            } catch (_: Exception) {
                // Fallback to ID token only
            }
            resolveSignInResult(call, idToken, accessToken, email)
        }
    }

    private fun resolveSignInResult(
        call: PluginCall,
        idToken: String?,
        accessToken: String,
        email: String
    ) {
        val ret = JSObject()
        ret.put("idToken", idToken)
        ret.put("accessToken", accessToken)
        ret.put("email", email)
        ret.put("expiresInSec", 3500)
        activity.runOnUiThread {
            call.resolve(ret)
        }
    }

    private fun clearPendingRecovery() {
        pendingRecoveryAccount = null
        pendingRecoveryIdToken = null
        pendingRecoveryEmail = ""
        pendingRecoveryScopes = emptyList()
    }

    @PluginMethod
    fun openCustomTabsOAuth(call: PluginCall) {
        val authUrl = call.getString("authUrl")?.trim().orEmpty()
        val scheme = call.getString("callbackScheme")?.trim().orEmpty()
        if (!authUrl.startsWith("https://accounts.google.com/o/oauth2/v2/auth")) {
            call.reject("Invalid OAuth authorization URL")
            return
        }
        pendingCustomTabsCall?.reject("Replaced by a newer OAuth sign-in request")
        pendingCustomTabsCall = call
        pendingCallbackScheme = scheme

        try {
            val customTabs = CustomTabsIntent.Builder().build()
            customTabs.launchUrl(activity, Uri.parse(authUrl))
        } catch (_: Exception) {
            try {
                activity.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(authUrl)))
            } catch (e: Exception) {
                pendingCustomTabsCall = null
                pendingCallbackScheme = null
                call.reject("No browser available to open Google sign-in: ${e.localizedMessage}")
            }
        }
    }

    override fun handleOnNewIntent(intent: Intent?) {
        super.handleOnNewIntent(intent)
        val data = intent?.data ?: return
        val scheme = pendingCallbackScheme ?: return
        val call = pendingCustomTabsCall ?: return
        if (data.scheme == scheme) {
            pendingCustomTabsCall = null
            pendingCallbackScheme = null
            val ret = JSObject()
            ret.put("callbackUrl", data.toString())
            call.resolve(ret)
        }
    }

    override fun handleOnDestroy() {
        pendingCustomTabsCall = null
        pendingCallbackScheme = null
        clearPendingRecovery()
        executor.shutdownNow()
        super.handleOnDestroy()
    }
}
