package io.github.danebuechler.claudeisland

import android.content.Context
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow

/** Everything you can customise in Settings. */
data class Settings(
    val themeMode: String = "system",      // system | light | dark
    val phoneColours: Boolean = false,     // Material You (wallpaper colours)
    val accent: Int = 0,                   // index into Palette.accents
    val heroColour: Int = 0,               // index into Palette.robots (his body)
    val mateColour: Int = 1,               // her body
    val nightBanner: Boolean = true,       // the starry sky and grass on Home
    val showWeek: Boolean = true,
    val showUsage: Boolean = true,
    val keepConnected: Boolean = true,     // background connection for notifications
    val notifyApprovals: Boolean = true,
    val notifyQuestions: Boolean = true,
    val notifyDone: Boolean = false,
    val chatModel: String = "sonnet",
    val chatEffort: String = "medium",
    val holiday: Boolean = true,           // snow and Santa hats on the widgets
    val textSize: Float = 1f,              // 0.9 small, 1 default, 1.15 large, 1.3 largest
    val font: String = "classic",          // classic (serif titles) | modern | typewriter
    val corners: String = "round",         // round | soft | square
    val blackDark: Boolean = false,        // pure black in dark mode (saves power on OLED)
    val sky: String = "auto",              // banner sky: auto (follows theme) | night | day
    val bubbles: String = "bubbles",       // chat replies: bubbles | plain
    val chatRobots: Boolean = true,        // a robot beside Claude's replies
    val startTab: String = "home",         // home | chat
    val lockStyle: String = "dark",        // lock-screen widget: dark | glass | clear
    val lockRing: String = "blue",         // its rings: blue | accent | white
)

object Prefs {
    private const val FILE = "settings"
    private val flow = MutableStateFlow(Settings())
    val settings: StateFlow<Settings> get() = flow

    fun load(context: Context) {
        val p = context.getSharedPreferences(FILE, Context.MODE_PRIVATE)
        val d = Settings()
        flow.value = Settings(
            themeMode = p.getString("themeMode", d.themeMode)!!,
            phoneColours = p.getBoolean("phoneColours", d.phoneColours),
            accent = p.getInt("accent", d.accent),
            heroColour = p.getInt("heroColour", d.heroColour),
            mateColour = p.getInt("mateColour", d.mateColour),
            nightBanner = p.getBoolean("nightBanner", d.nightBanner),
            showWeek = p.getBoolean("showWeek", d.showWeek),
            showUsage = p.getBoolean("showUsage", d.showUsage),
            keepConnected = p.getBoolean("keepConnected", d.keepConnected),
            notifyApprovals = p.getBoolean("notifyApprovals", d.notifyApprovals),
            notifyQuestions = p.getBoolean("notifyQuestions", d.notifyQuestions),
            notifyDone = p.getBoolean("notifyDone", d.notifyDone),
            chatModel = p.getString("chatModel", d.chatModel)!!,
            chatEffort = p.getString("chatEffort", d.chatEffort)!!,
            holiday = p.getBoolean("holiday", d.holiday),
            textSize = p.getFloat("textSize", d.textSize),
            font = p.getString("font", d.font)!!,
            corners = p.getString("corners", d.corners)!!,
            blackDark = p.getBoolean("blackDark", d.blackDark),
            sky = p.getString("sky", d.sky)!!,
            bubbles = p.getString("bubbles", d.bubbles)!!,
            chatRobots = p.getBoolean("chatRobots", d.chatRobots),
            startTab = p.getString("startTab", d.startTab)!!,
            lockStyle = p.getString("lockStyle", d.lockStyle)!!,
            lockRing = p.getString("lockRing", d.lockRing)!!,
        )
    }

    fun update(context: Context, change: (Settings) -> Settings) {
        val s = change(flow.value)
        flow.value = s
        context.getSharedPreferences(FILE, Context.MODE_PRIVATE).edit()
            .putString("themeMode", s.themeMode)
            .putBoolean("phoneColours", s.phoneColours)
            .putInt("accent", s.accent)
            .putInt("heroColour", s.heroColour)
            .putInt("mateColour", s.mateColour)
            .putBoolean("nightBanner", s.nightBanner)
            .putBoolean("showWeek", s.showWeek)
            .putBoolean("showUsage", s.showUsage)
            .putBoolean("keepConnected", s.keepConnected)
            .putBoolean("notifyApprovals", s.notifyApprovals)
            .putBoolean("notifyQuestions", s.notifyQuestions)
            .putBoolean("notifyDone", s.notifyDone)
            .putString("chatModel", s.chatModel)
            .putString("chatEffort", s.chatEffort)
            .putBoolean("holiday", s.holiday)
            .putFloat("textSize", s.textSize)
            .putString("font", s.font)
            .putString("corners", s.corners)
            .putBoolean("blackDark", s.blackDark)
            .putString("sky", s.sky)
            .putString("bubbles", s.bubbles)
            .putBoolean("chatRobots", s.chatRobots)
            .putString("startTab", s.startTab)
            .putString("lockStyle", s.lockStyle)
            .putString("lockRing", s.lockRing)
            .apply()
    }
}
