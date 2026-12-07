package org.haccplabels.app.sync

import android.content.Context
import androidx.work.Worker
import androidx.work.WorkerParameters
import java.io.IOException

/** One exchange with the Zentrale in the background; network errors are retried later. */
class SyncWorker(context: Context, params: WorkerParameters) : Worker(context, params) {
    override fun doWork(): Result {
        val z = Zentrale(applicationContext)
        if (!z.paired) return Result.success()
        return try {
            if (z.sync()) Zentrale.onCentralChanged?.invoke()
            Result.success()
        } catch (e: Zentrale.Revoked) {
            z.failed(e.message ?: "Entkoppelt.")
            Result.failure()
        } catch (e: Zentrale.Refused) {
            z.failed(e.message ?: "Abgelehnt.")
            Result.failure()
        } catch (e: IOException) {
            z.failed("Zentrale nicht erreichbar: " + (e.message ?: e.javaClass.simpleName))
            if (runAttemptCount < 5) Result.retry() else Result.failure()
        } catch (e: Exception) {
            z.failed("Abgleich fehlgeschlagen: " + (e.message ?: e.javaClass.simpleName))
            Result.failure()
        }
    }
}
