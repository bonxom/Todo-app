package click.orbittodo.android.core.data.repository

import android.annotation.SuppressLint
import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import click.orbittodo.android.core.common.ApplicationScope
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.ExperimentalForInheritanceCoroutinesApi
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.FlowCollector
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.shareIn
import java.util.concurrent.ConcurrentHashMap
import javax.inject.Inject
import javax.inject.Singleton

interface WorkspaceConnectivity {
    val online: StateFlow<Boolean>
}

@Singleton
class AndroidWorkspaceConnectivity
    @Inject
    constructor(
        @ApplicationContext context: Context,
        @ApplicationScope scope: CoroutineScope,
    ) : WorkspaceConnectivity {
        private val connectivityManager: ConnectivityManager? =
            context.getSystemService(ConnectivityManager::class.java)

        override val online: StateFlow<Boolean> =
            ConnectivityStateFlow(
                connectivityManager = connectivityManager,
                scope = scope,
            )
    }

@OptIn(ExperimentalForInheritanceCoroutinesApi::class)
private class ConnectivityStateFlow(
    private val connectivityManager: ConnectivityManager?,
    scope: CoroutineScope,
) : StateFlow<Boolean> {
    private val shared: SharedFlow<Boolean> =
        observeConnectivity(connectivityManager)
            .distinctUntilChanged()
            .shareIn(
                scope = scope,
                started = SharingStarted.WhileSubscribed(replayExpirationMillis = 0L),
                replay = 1,
            )

    override val value: Boolean
        get() = shared.replayCache.lastOrNull() ?: isNetworkAvailable(connectivityManager)

    override val replayCache: List<Boolean>
        get() = listOf(value)

    override suspend fun collect(collector: FlowCollector<Boolean>): Nothing {
        shared.collect(collector)
    }
}

@SuppressLint("MissingPermission")
@Suppress("SwallowedException")
private fun observeConnectivity(connectivityManager: ConnectivityManager?): Flow<Boolean> =
    callbackFlow {
        trySend(isNetworkAvailable(connectivityManager))
        if (connectivityManager == null) {
            awaitClose()
            return@callbackFlow
        }

        val availableNetworks = ConcurrentHashMap.newKeySet<Network>()
        val callback =
            object : ConnectivityManager.NetworkCallback() {
                override fun onAvailable(network: Network) {
                    availableNetworks.add(network)
                    trySend(true)
                }

                override fun onLost(network: Network) {
                    availableNetworks.remove(network)
                    trySend(availableNetworks.isNotEmpty())
                }
            }

        val request =
            NetworkRequest.Builder()
                .removeCapability(NetworkCapabilities.NET_CAPABILITY_NOT_VPN)
                .build()
        var registered = false
        try {
            connectivityManager.registerNetworkCallback(request, callback)
            registered = true
        } catch (_: SecurityException) {
            trySend(true)
        } catch (_: IllegalArgumentException) {
            trySend(true)
        }

        awaitClose {
            if (registered) {
                unregisterSafely(connectivityManager, callback)
            }
        }
    }

@SuppressLint("MissingPermission")
@Suppress("SwallowedException")
private fun isNetworkAvailable(connectivityManager: ConnectivityManager?): Boolean =
    if (connectivityManager == null) {
        true
    } else {
        try {
            val activeNetwork = connectivityManager.activeNetwork
            activeNetwork != null && connectivityManager.getNetworkCapabilities(activeNetwork) != null
        } catch (_: SecurityException) {
            true
        }
    }

@Suppress("SwallowedException")
private fun unregisterSafely(
    connectivityManager: ConnectivityManager,
    callback: ConnectivityManager.NetworkCallback,
) {
    try {
        connectivityManager.unregisterNetworkCallback(callback)
    } catch (_: IllegalArgumentException) {
        // Already unregistered by the platform.
    } catch (_: SecurityException) {
        // Permission unavailable in the current environment.
    }
}
