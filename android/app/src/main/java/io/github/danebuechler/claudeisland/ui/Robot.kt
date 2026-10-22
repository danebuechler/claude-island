package io.github.danebuechler.claudeisland.ui

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.sin
import kotlin.random.Random

private val Eye = Color(0xFF1C1C1F)

/**
 * The Claude Island robot (robot.js, redrawn for Compose): a rounded face
 * with two dot eyes and two small arms. working bobs and wiggles its arms,
 * waiting glows amber, done shows happy eyes, idle blinks now and then.
 */
@Composable
fun Robot(color: Color, state: String, modifier: Modifier = Modifier, size: Dp = 48.dp, glow: Boolean = true) {
    val t by rememberInfiniteTransition(label = "robot").animateFloat(
        initialValue = 0f, targetValue = 1000f,
        animationSpec = infiniteRepeatable(tween(1_000_000, easing = LinearEasing), RepeatMode.Restart),
        label = "time",
    )
    Canvas(modifier.size(size)) {
        val u = this.size.minDimension / 26f
        scale(u, u, pivot = Offset.Zero) { drawRobot(color, state, t, glow) }
    }
}

fun DrawScope.drawRobot(body: Color, state: String, t: Float, glow: Boolean = true) {
    val busy = state == "working" || state == "waiting"
    val bob = if (busy) sin(t * 2 * PI / 1.3).toFloat() * 1.6f else 0f
    if (busy && glow) {
        val pulse = 0.5f + 0.5f * sin(t * 2 * PI / 1.6).toFloat()
        val g = if (state == "waiting") Color(0xFFF5B545) else Color(0xFFFFA373)
        drawCircle(
            Brush.radialGradient(listOf(g.copy(alpha = 0.30f + 0.25f * pulse), Color.Transparent), Offset(13f, 13f + bob), 13f),
            radius = 13f, center = Offset(13f, 13f + bob),
        )
    }
    translate(0f, bob) {
        val wiggle = if (busy) sin(t * 2 * PI / 0.65).toFloat() * 0.8f else 0f
        arm(body, 3.8f, 13.6f - wiggle, 0f)
        arm(body, 22.2f, 13.6f + wiggle, 0f)
        drawRoundRect(body, Offset(5.5f, 5f), Size(15f, 15f), CornerRadius(4.2f))
        if (state == "done") {
            for (x in listOf(10f, 16f)) {
                val p = Path().apply { moveTo(x - 1.6f, 12.6f); lineTo(x, 11f); lineTo(x + 1.6f, 12.6f) }
                drawPath(p, Eye, style = Stroke(1.5f, cap = StrokeCap.Round))
            }
        } else {
            // Blink for a moment every few seconds.
            val phase = (t % 4.3f)
            val open = if (phase < 0.12f) (abs(phase - 0.06f) / 0.06f).coerceIn(0.12f, 1f) else 1f
            for (x in listOf(10f, 16f)) {
                scale(1f, open, pivot = Offset(x, 12f)) { drawCircle(Eye, 1.7f, Offset(x, 12f)) }
            }
        }
        if (state == "waiting") {
            // An amber "!" above the head.
            drawRoundRect(Color(0xFFF5B545), Offset(12.2f, -1.5f), Size(1.6f, 3.6f), CornerRadius(0.8f))
            drawCircle(Color(0xFFF5B545), 0.85f, Offset(13f, 3.3f))
        }
    }
}

private fun DrawScope.arm(color: Color, x: Float, y: Float, angle: Float) {
    rotate(angle, pivot = Offset(x, y)) {
        drawRoundRect(color, Offset(x - 1.6f, y - 0.4f), Size(3.2f, 4.6f), CornerRadius(1.5f))
    }
}

/**
 * The dropdown's banner: a night sky with stars, pixel grass and flowers,
 * and the two robots. In the light theme the sky turns to day.
 */
@Composable
fun MeadowBanner(hero: Color, mate: Color, heroState: String, modifier: Modifier = Modifier, night: Boolean = true, height: Dp = 132.dp) {
    val t by rememberInfiniteTransition(label = "meadow").animateFloat(
        0f, 1000f, infiniteRepeatable(tween(1_000_000, easing = LinearEasing)), label = "time",
    )
    val stars = remember { List(40) { Triple(Random(it * 7 + 1).nextFloat(), Random(it * 13 + 5).nextFloat(), Random(it).nextFloat()) } }
    Box(modifier.fillMaxWidth().height(height)) {
        Canvas(Modifier.fillMaxWidth().height(height)) {
            val w = size.width
            val h = size.height
            val sky = if (night) listOf(Color(0xFF0B0D18), Color(0xFF1B2450)) else listOf(Color(0xFF8EC5F2), Color(0xFFD9EEFB))
            drawRect(Brush.verticalGradient(sky), size = Size(w, h))
            if (night) {
                for ((x, y, s) in stars) {
                    val tw = 0.45f + 0.55f * (0.5f + 0.5f * sin(t * 1.7f + s * 20f))
                    val px = 2.dp.toPx() * (if (s > 0.85f) 1.5f else 1f)
                    drawRect(Color.White.copy(alpha = tw * 0.9f), Offset(x * w, y * (h - 40.dp.toPx())), Size(px, px))
                }
            } else {
                drawCircle(Color(0xFFFFE07A), 14.dp.toPx(), Offset(w - 40.dp.toPx(), 28.dp.toPx()))
            }
            // Pixel grass: blades of different heights, flowers here and there.
            val px = 3.dp.toPx()
            val ground = h - 16.dp.toPx()
            drawRect(Palette.grassDark, Offset(0f, ground), Size(w, h - ground))
            var x = 0f
            var i = 0
            val flowers = listOf(Color(0xFFFF8A80), Color(0xFFFFE07A), Color(0xFFB594E6), Color.White)
            while (x < w) {
                val r = Random(i * 31 + 7)
                val blade = (1 + r.nextInt(3)) * px
                drawRect(if (r.nextBoolean()) Palette.grass else Palette.grassLight, Offset(x, ground - blade), Size(px, blade + px))
                if (r.nextInt(14) == 0) {
                    val c = flowers[r.nextInt(flowers.size)]
                    drawRect(Palette.grass, Offset(x, ground - 4 * px), Size(px, 4 * px))
                    drawRect(c, Offset(x - px, ground - 5 * px), Size(3 * px, px))
                    drawRect(c, Offset(x, ground - 6 * px), Size(px, 3 * px))
                }
                x += px
                i++
            }
            // The robots stand on the grass, a little apart.
            val unit = 52.dp.toPx() / 26f
            val top = ground - 22 * unit
            val right = w - 16.dp.toPx() - 26 * unit
            translate(right - 30 * unit, top) { scale(unit, unit, pivot = Offset.Zero) { drawRobot(mate, "idle", t, false) } }
            translate(right, top) { scale(unit, unit, pivot = Offset.Zero) { drawRobot(hero, heroState, t) } }
        }
    }
}
