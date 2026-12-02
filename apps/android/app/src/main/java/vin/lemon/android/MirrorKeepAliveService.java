package vin.lemon.android;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import android.webkit.WebView;

import androidx.core.app.NotificationCompat;

import java.lang.ref.WeakReference;

/**
 * 远程控制（镜像）会话的前台保活服务。
 *
 * <p>页面退到后台后，系统会把 WebView 的 JS 定时器节流到每分钟一次甚至暂停，而远控心跳
 * 要求每 30s 一次、Worker 连丢两个周期（约 75s）就关桥。这里把进程提到前台优先级，
 * 并由原生 Handler 按 30s 协议周期调用页面的心跳钩子
 * （{@code window.__lcodeRemotePingTick}），不依赖会被节流的 JS 定时器。
 * 前台不持 WakeLock，后台只在心跳窗口短持锁；深睡允许回收 socket，醒来原页面恢复。
 *
 * <p>只在镜像页面打开期间运行；回到本机工作区或退出应用时立即停止，避免常驻耗电。
 */
public final class MirrorKeepAliveService extends Service {
    private static final String CHANNEL_ID = "remote-keepalive";
    private static final int NOTIFICATION_ID = 41721;
    private static final String ACTION_ALARM_TICK = "vin.lemon.android.KEEPALIVE_TICK";
    private static final int ALARM_REQUEST_CODE = 41722;
    /** 与 Worker 协议同频，不用更高频心跳换保活。 */
    private static final long TICK_INTERVAL_MS = 30_000L;
    /** 后台只在心跳发送/探活窗口持锁；前台由系统正常调度，不持锁。 */
    private static final long WAKELOCK_LEASE_MS = 10_000L;
    /** 连续丢失目标 WebView 的容忍拍数（约 3 分钟），超限自动停止空转服务。 */
    private static final int MAX_IDLE_TICKS = 6;
    private static final String PING_SCRIPT =
            "window.__lcodeRemotePingTick&&window.__lcodeRemotePingTick()";

    /** 当前镜像页的 WebView；弱引用避免服务拖住已销毁的页面。 */
    private static volatile WeakReference<WebView> target;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private PowerManager.WakeLock wakeLock;
    private boolean ticking;
    private int idleTicks;

    private final Runnable tick = new Runnable() {
        @Override public void run() {
            if (!ticking) return;
            WeakReference<WebView> ref = target;
            WebView view = ref == null ? null : ref.get();
            PowerManager power = getSystemService(PowerManager.class);
            if (power != null && !power.isInteractive()) {
                if (Build.VERSION.SDK_INT >= 23 && power.isDeviceIdleMode()) {
                    // 不为对抗深睡永久占 CPU。Worker 可过期 socket，设备授权和恢复地址仍在，
                    // 回前台由 MainActivity 探活并原页面重连，远控计算始终留在桌面。
                    handler.removeCallbacks(tick);
                    cancelScreenOffAlarm();
                    releaseWakeLock();
                    ticking = false;
                    return;
                }
                ensureWakeLockHeld();
                handler.postDelayed(MirrorKeepAliveService.this::releaseWakeLock, WAKELOCK_LEASE_MS);
                // 息屏放锁后 Handler.postDelayed 基于 uptimeMillis 会随 CPU 挂起；
                // 搭配免特殊权限的 AlarmManager 时间窗唤醒，保证 30s 协议心跳不因息屏停拍。
                scheduleScreenOffAlarm();
            } else {
                cancelScreenOffAlarm();
                releaseWakeLock();
            }
            if (view != null) {
                idleTicks = 0;
                try {
                    // 原生补拍只驱动 socket，不唤醒整个页面渲染器。
                    view.evaluateJavascript(PING_SCRIPT, null);
                } catch (RuntimeException ignored) {
                    // 页面或渲染进程销毁后等待生命周期重建，不在服务内持有新 WebView。
                }
            } else if (++idleTicks >= MAX_IDLE_TICKS) {
                // 目标页面已长时间不存在（例如进程重建后未再进入镜像页），主动退出避免后台白挂通知与耗电。
                stopSelf();
                return;
            }
            handler.postDelayed(this, TICK_INTERVAL_MS);
        }
    };

    /** 由 MainActivity 在打开镜像页后调用；页面销毁时清空。 */
    static void setTarget(WebView webView) {
        target = webView == null ? null : new WeakReference<>(webView);
    }

    static void clearTarget() {
        target = null;
    }

    static void start(Context context) {
        // 只在 onPause 仍可见的窗口内调用：普通启动不产生系统 FGS 超时请求，
        // onStartCommand 同步提升为前台服务；快速返回时可直接停止，不会留下延时崩溃。
        // 系统若仍拒绝后台启动，不能让退后台路径崩溃；页面心跳与回前台探活会继续恢复。
        try {
            context.startService(new Intent(context, MirrorKeepAliveService.class));
        } catch (RuntimeException ignored) {
            // 后台启动限制或 ROM 拦截：本次不保活，不升级为崩溃。
        }
    }

    static void stop(Context context) {
        context.stopService(new Intent(context, MirrorKeepAliveService.class));
    }

    @Override public void onCreate() {
        super.onCreate();
        ensureChannel();
        PowerManager power = getSystemService(PowerManager.class);
        if (power != null) {
            // 按包名隔离 WakeLock 标签，方便原版与共存版在系统电池统计中各自独立归因。
            wakeLock = power.newWakeLock(
                    PowerManager.PARTIAL_WAKE_LOCK, getPackageName() + ":mirror-keepalive");
            wakeLock.setReferenceCounted(false);
        }
    }

    private void ensureWakeLockHeld() {
        PowerManager power = getSystemService(PowerManager.class);
        if (power != null && !power.isInteractive() && wakeLock != null && !wakeLock.isHeld()) {
            wakeLock.acquire(WAKELOCK_LEASE_MS + 2_000L);
        }
    }

    private void releaseWakeLock() {
        if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
    }

    private PendingIntent alarmPendingIntent() {
        Intent intent = new Intent(this, MirrorKeepAliveService.class).setAction(ACTION_ALARM_TICK);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        return PendingIntent.getService(this, ALARM_REQUEST_CODE, intent, flags);
    }

    private void scheduleScreenOffAlarm() {
        AlarmManager alarm = getSystemService(AlarmManager.class);
        if (alarm == null) return;
        long triggerAt = SystemClock.elapsedRealtime() + TICK_INTERVAL_MS;
        try {
            alarm.setWindow(AlarmManager.ELAPSED_REALTIME_WAKEUP, triggerAt, 5_000L, alarmPendingIntent());
        } catch (RuntimeException ignored) {
            // 闹钟受限时保留 Handler 心跳，避免崩溃。
        }
    }

    private void cancelScreenOffAlarm() {
        AlarmManager alarm = getSystemService(AlarmManager.class);
        if (alarm == null) return;
        try {
            alarm.cancel(alarmPendingIntent());
        } catch (RuntimeException ignored) {
            // 服务退出清理容错。
        }
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        boolean isAlarmTick = intent != null && ACTION_ALARM_TICK.equals(intent.getAction());
        if (!isAlarmTick || !ticking) {
            idleTicks = 0;
            ensureWakeLockHeld();
            Notification notification = buildNotification();
            try {
                if (Build.VERSION.SDK_INT >= 34) {
                    // connectedDevice：与已配对电脑维持网络连接，属于该类型；dataSync 在 Android 15
                    // 有 6 小时/24 小时上限，无法满足长时间远控。
                    startForeground(NOTIFICATION_ID, notification,
                            ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE);
                } else {
                    startForeground(NOTIFICATION_ID, notification);
                }
            } catch (RuntimeException exception) {
                // 闹钟在进程被杀后从后台拉起时可能被系统拒绝；退出空转，不留下崩溃。
                stopSelf();
                return START_NOT_STICKY;
            }
        } else {
            ensureWakeLockHeld();
        }
        handler.removeCallbacksAndMessages(null);
        if (!ticking) ticking = true;
        handler.post(tick);
        return START_STICKY;
    }

    @Override public void onDestroy() {
        ticking = false;
        handler.removeCallbacksAndMessages(null);
        cancelScreenOffAlarm();
        if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
        wakeLock = null;
        super.onDestroy();
    }

    @Override public IBinder onBind(Intent intent) {
        return null;
    }

    private void ensureChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager == null) return;
        NotificationChannel channel = new NotificationChannel(CHANNEL_ID,
                getString(R.string.keepalive_channel),
                NotificationManager.IMPORTANCE_LOW);
        channel.setDescription(getString(R.string.keepalive_channel_description));
        channel.setShowBadge(false);
        manager.createNotificationChannel(channel);
    }

    private Notification buildNotification() {
        Intent open = new Intent(this, MainActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent content = PendingIntent.getActivity(this, 0, open,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        return new NotificationCompat.Builder(this, CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_notification)
                .setContentTitle(getString(R.string.keepalive_title))
                .setContentText(getString(R.string.keepalive_body))
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .setCategory(NotificationCompat.CATEGORY_SERVICE)
                .setOngoing(true)
                .setSilent(true)
                .setShowWhen(false)
                .setContentIntent(content)
                .build();
    }
}
