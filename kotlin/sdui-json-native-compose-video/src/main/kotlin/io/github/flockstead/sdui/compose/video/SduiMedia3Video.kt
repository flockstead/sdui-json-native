package io.github.flockstead.sdui.compose.video

import android.app.Activity
import android.content.Context
import android.content.ContextWrapper
import android.graphics.Color
import android.net.Uri
import android.os.SystemClock
import android.view.LayoutInflater
import androidx.annotation.OptIn
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.Saver
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.compose.LifecycleStartEffect
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.MediaSource
import androidx.media3.ui.AspectRatioFrameLayout
import androidx.media3.ui.PlayerView
import io.github.flockstead.sdui.compose.SduiVideoState
import io.github.flockstead.sdui.core.component.SduiContentMode

/**
 * Media3（ExoPlayer と標準の再生の操作 `PlayerView`）で `video` を再生する、同梱の動画のプロバイダ（仕様 13 節。iOS の
 * `SduiAVPlayerVideo` と同じ役目）。
 *
 * 動画の取得は Media3 が URL から行う（アプリが `videoProvider` で選んだときだけ使う。ライブラリの既定では取得しない）。
 * 受けるのは `http` / `https` の URL だけ（ほかは失敗として知らせる）。認証のヘッダ・キャッシュなど取得の仕方を変えるときは、
 * [mediaSourceFactory] を渡す（例: `DefaultMediaSourceFactory(CacheDataSource.Factory()…)`。最初に描いたときのものを使う）。
 * 再生の操作は Media3 の標準（`controls`）。最初のコマを描けるまでは透明で（操作も出さない）、下の `poster` が見える。
 * 音は `muted` に従う。アプリが裏に回ったらすぐ止め、描かなくなったらプレーヤーを放す。`shouldPrepare` が偽の間（画面の外）は
 * 読み込まず、読み込んだものは止めて手放す（`poster` が見える）。端末の回転などで Activity を作り直したときは、見ていた所から続ける。
 *
 * ```kotlin
 * SduiConfiguration(videoProvider = { state -> SduiMedia3Video(state) }) { SduiView(document) }
 * ```
 */
@OptIn(UnstableApi::class)
@Composable
public fun SduiMedia3Video(state: SduiVideoState, modifier: Modifier = Modifier, mediaSourceFactory: MediaSource.Factory? = null) {
    val context = LocalContext.current
    val current by rememberUpdatedState(state)
    val player = remember {
        ExoPlayer.Builder(context).apply { if (mediaSourceFactory != null) setMediaSourceFactory(mediaSourceFactory) }.build()
    }
    val control = remember(player) { Control() }
    val resume = rememberResume(context, player)
    var ready by remember { mutableStateOf(false) }
    DisposableEffect(player) {
        val listener = object : Player.Listener {
            override fun onRenderedFirstFrame() {
                if (!control.failed) ready = true
            }

            override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) {
                // 利用者の操作（とライブラリの設定）だけを見る。音声のフォーカス・イヤホンが抜けた、などは利用者の操作ではない。
                if (control.failed || reason != Player.PLAY_WHEN_READY_CHANGE_REASON_USER_REQUEST) return
                // 知らせが遅れて届いても取り違えないよう、今の値で見る。ライブラリが決めた向き（intended）と違えば利用者の操作。
                val now = player.playWhenReady
                if (now == control.intended) return
                control.intended = now
                if (now) current.userDidPlay() else current.userDidPause()
            }

            override fun onPlaybackStateChanged(playbackState: Int) {
                // loop の動画は REPEAT_MODE_ONE で繰り返すので、終わりは来ない。
                if (playbackState != Player.STATE_ENDED || current.video.loop) return
                control.intended = false
                player.playWhenReady = false
                current.didEnd()
            }

            override fun onPlayerError(error: PlaybackException) {
                fail(player, control, current, error.message ?: "the video could not be played (${error.errorCodeName})")
                ready = false
            }
        }
        player.addListener(listener)
        onDispose {
            player.removeListener(listener)
            player.release()
        }
    }
    // アプリが裏に回ったら、描き直しを待たずに止める（裏では Compose の時計が止まり、shouldPlay の変化が届かない）。
    // 前に戻ったら、今の shouldPlay に合わせ直す。どちらも利用者の操作としては知らせない。
    // 外れるときにも止める（そのあとで上の DisposableEffect がプレーヤーを手放す。外すのは書いた順の逆）。
    LifecycleStartEffect(player) {
        if (!control.failed) {
            control.intended = current.shouldPlay
            player.playWhenReady = current.shouldPlay
        }
        onStopOrDispose {
            if (!control.failed) {
                control.intended = false
                player.playWhenReady = false
            }
        }
    }
    val url = state.video.url
    val prepare = state.shouldPrepare
    LaunchedEffect(player, url, prepare) {
        ready = false
        control.failed = false
        control.intended = false
        player.playWhenReady = false
        val scheme = url?.let { Uri.parse(it).scheme?.lowercase() }
        when {
            // 画面の外: 取得・デコーダを手放す（stop で読み込みをやめ、項目も外す）。
            !prepare -> {
                player.stop()
                player.clearMediaItems()
            }
            url == null -> player.clearMediaItems()
            scheme != "http" && scheme != "https" -> {
                player.clearMediaItems()
                fail(player, control, current, "not an http(s) URL: $url")
            }
            else -> {
                player.setMediaItem(MediaItem.fromUri(url), resume.take(url))
                player.prepare()
            }
        }
    }
    LaunchedEffect(player, url, prepare, state.shouldPlay) {
        if (control.failed || state.shouldPlay == control.intended) return@LaunchedEffect
        control.intended = state.shouldPlay
        // 終わった所から再生し直すときは初めに戻す。
        if (state.shouldPlay && player.playbackState == Player.STATE_ENDED) player.seekTo(0)
        player.playWhenReady = state.shouldPlay
    }
    val controls = state.video.controls && ready
    val fill = state.video.contentMode == SduiContentMode.FILL
    val muted = state.video.muted
    val loop = state.video.loop
    AndroidView(
        factory = { viewContext ->
            // 自分のレイアウトなので PlayerView に決まっている（TextureView で描くための設定はレイアウトにしか書けない）。
            (LayoutInflater.from(viewContext).inflate(R.layout.sdui_media3_player_view, null, false) as PlayerView).apply {
                this.player = player
                setBackgroundColor(Color.TRANSPARENT)
            }
        },
        update = { view ->
            view.useController = controls
            view.resizeMode = if (fill) AspectRatioFrameLayout.RESIZE_MODE_ZOOM else AspectRatioFrameLayout.RESIZE_MODE_FIT
            // 消音・繰り返しは値をそのまま写すだけなので、ビューの設定と一緒にここで合わせる（効果は要らない）。
            player.volume = if (muted) 0f else 1f
            player.repeatMode = if (loop) Player.REPEAT_MODE_ONE else Player.REPEAT_MODE_OFF
        },
        onRelease = { view -> view.player = null },
        modifier = modifier.fillMaxSize().alpha(if (ready) 1f else 0f),
    )
}

/** 失敗を 1 度だけ知らせ、止める（失敗した動画は、ライブラリがやり直すと決めるまで再生しない）。 */
private fun fail(player: Player, control: Control, state: SduiVideoState, message: String) {
    if (control.failed) return
    control.failed = true
    control.intended = false
    player.playWhenReady = false
    state.didFail(message)
}

/**
 * 作り直しの前に見ていた動画と位置（ミリ秒）と、保存した時刻（[SystemClock.elapsedRealtime]）。初めの読み込みで 1 度だけ使う。
 * 一覧（LazyColumn）の外に出た項目の保存した値はずっと残るので、作り直しのすぐ後でなければ使わない（初めから再生する）。
 */
private class Resume(private var url: String? = null, private val position: Long = 0, private val savedAt: Long = 0) {
    fun take(next: String): Long {
        val fresh = SystemClock.elapsedRealtime() - savedAt in 0..RESUME_MILLIS
        return (if (next == url && fresh) position else 0L).also { url = null }
    }

    /** まだ使っていない値を、そのまま保存し直す形（使った後なら `null`）。 */
    fun unused(): ArrayList<Any>? = url?.let { arrayListOf(it, position, savedAt) }
}

/** 作り直しの前の位置を使う長さ（ミリ秒）。作り直した画面を描くまでには十分で、一覧を送って戻ってきた動画には使わない長さ。 */
private const val RESUME_MILLIS = 5_000L

/**
 * Activity を作り直すときだけ、見ている位置を保存して読み戻す（iOS は回転でプレーヤーを作り直さない）。別の画面・一覧の外から
 * 戻ったときは、両 OS とも初めから再生するので保存しない。
 */
@Composable
private fun rememberResume(context: Context, player: Player): Resume {
    val saver = remember(context, player) {
        val activity = context.findActivity()
        Saver<Resume, ArrayList<Any>>(
            save = { resume ->
                val url = player.currentMediaItem?.localConfiguration?.uri?.toString()
                when {
                    activity?.isChangingConfigurations != true -> null
                    url == null -> resume.unused()
                    else -> {
                        // 最後まで見た動画は、次に再生すると初めからなので、初めに戻しておく。
                        val position = if (player.playbackState == Player.STATE_ENDED) 0L else player.currentPosition
                        arrayListOf(url, position, SystemClock.elapsedRealtime())
                    }
                }
            },
            restore = { saved ->
                Resume(saved.getOrNull(0) as? String, saved.getOrNull(1) as? Long ?: 0L, saved.getOrNull(2) as? Long ?: 0L)
            },
        )
    }
    return rememberSaveable(saver = saver) { Resume() }
}

private tailrec fun Context.findActivity(): Activity? = when (this) {
    is Activity -> this
    is ContextWrapper -> baseContext.findActivity()
    else -> null
}

/** 1 本のプレーヤーの、ライブラリが決めた向きと失敗の印（リスナーと効果の間で共有する。メインスレッドだけで触る）。 */
private class Control {
    var intended = false
    var failed = false
}
