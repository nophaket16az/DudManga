const fs = require('fs');
const path = require('path');
const { AndroidConfig, withDangerousMod, withMainApplication } = require('@expo/config-plugins');

const CLASS_NAME = 'PerformancePictures';

const source = (packageName) => `package ${packageName}

import android.content.Context
import android.content.res.Resources
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.ColorFilter
import android.graphics.Paint
import android.graphics.PixelFormat
import android.graphics.Rect
import android.graphics.drawable.Drawable
import android.os.Build
import com.bumptech.glide.Glide
import com.bumptech.glide.Registry
import com.bumptech.glide.load.ImageHeaderParser.ImageType
import com.bumptech.glide.load.ImageHeaderParserUtils
import com.bumptech.glide.load.Options
import com.bumptech.glide.load.ResourceDecoder
import com.bumptech.glide.load.engine.Resource
import com.bumptech.glide.load.engine.bitmap_recycle.ArrayPool
import com.bumptech.glide.load.resource.bitmap.Downsampler
import com.bumptech.glide.load.resource.bitmap.LazyBitmapDrawableResource
import com.bumptech.glide.util.ByteBufferUtil
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.nio.ByteBuffer

/**
 * The "Performance" picture setting. Pictures go to graphics memory on a background thread, not while
 * the screen scrolls, and long ones are cut into pieces that every graphics chip accepts. Without the
 * setting, or when anything here fails, Glide goes on with its own decoders.
 */
object ${CLASS_NAME} {
  // The app creates this file when the setting is on, see src/services/performanceMode.ts.
  private const val SETTING_FILE = "performance-mode"

  // A picture longer than the graphics chip allows would be drawn black, without an error.
  private const val MAX_SIDE = 4096
  private const val PIECE_HEIGHT = 2048

  private val STILL_PICTURES =
    setOf(ImageType.JPEG, ImageType.PNG, ImageType.PNG_A, ImageType.WEBP, ImageType.WEBP_A)

  fun install(context: Context) {
    // Older versions of Android have no bitmaps in graphics memory.
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val setting = File(context.filesDir, SETTING_FILE)
    val glide = Glide.get(context)
    val registry = glide.registry
    val downsampler = Downsampler(
      registry.imageHeaderParsers,
      context.resources.displayMetrics,
      glide.bitmapPool,
      glide.arrayPool
    )
    // expo-image asks for drawables, and Glide tries these before its own decoders.
    for (long in listOf(true, false)) {
      registry.prepend(
        InputStream::class.java,
        Drawable::class.java,
        PictureDecoder(long, setting, registry, glide.arrayPool, downsampler, context.resources) { it }
      )
      registry.prepend(
        ByteBuffer::class.java,
        Drawable::class.java,
        PictureDecoder(long, setting, registry, glide.arrayPool, downsampler, context.resources) {
          ByteBufferUtil.toStream(it)
        }
      )
    }
  }

  private class PictureDecoder<T : Any>(
    private val long: Boolean,
    private val setting: File,
    private val registry: Registry,
    private val arrayPool: ArrayPool,
    private val downsampler: Downsampler,
    private val resources: Resources,
    private val open: (T) -> InputStream
  ) : ResourceDecoder<T, Drawable> {
    // Glide goes back to the start of the file before it calls [decode].
    override fun handles(source: T, options: Options): Boolean {
      if (!setting.exists()) return false
      val data = open(source)
      val type = ImageHeaderParserUtils.getType(registry.imageHeaderParsers, data, arrayPool)
      if (type !in STILL_PICTURES) return false
      val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
      BitmapFactory.decodeStream(data, null, bounds)
      return bounds.outWidth in 1..MAX_SIDE &&
        bounds.outHeight > 0 &&
        long == (bounds.outHeight > MAX_SIDE)
    }

    override fun decode(source: T, width: Int, height: Int, options: Options): Resource<Drawable>? {
      val pictureOptions = Options()
      pictureOptions.putAll(options)
      pictureOptions.set(Downsampler.ALLOW_HARDWARE_CONFIG, !long)
      val whole = downsampler.decode(open(source), width, height, pictureOptions) ?: return null
      if (!long) {
        @Suppress("UNCHECKED_CAST")
        return LazyBitmapDrawableResource.obtain(resources, whole) as Resource<Drawable>?
      }
      try {
        return PiecesResource(cut(whole.get()))
      } finally {
        whole.recycle()
      }
    }
  }

  /** Part of a long picture. [visible] leaves out the rows it shares with the pieces next to it. */
  private class Piece(val bitmap: Bitmap, val visible: Rect, val place: Rect)

  private class Pieces(val list: List<Piece>, val width: Int, val height: Int)

  private fun cut(whole: Bitmap): Pieces {
    val pieces = ArrayList<Piece>()
    try {
      for (top in 0 until whole.height step PIECE_HEIGHT) {
        val bottom = minOf(top + PIECE_HEIGHT, whole.height)
        // One more row on each side, so that scaling blends across the cut and leaves no line.
        val from = maxOf(top - 1, 0)
        val to = minOf(bottom + 1, whole.height)
        val copy = Bitmap.createBitmap(whole, 0, from, whole.width, to - from)
        val inGraphicsMemory = copy.copy(Bitmap.Config.HARDWARE, false)
        if (copy !== whole) copy.recycle()
        if (inGraphicsMemory == null) throw IOException("No graphics memory for a picture")
        pieces += Piece(
          inGraphicsMemory,
          Rect(0, top - from, whole.width, bottom - from),
          Rect(0, top, whole.width, bottom)
        )
      }
    } catch (e: Throwable) {
      pieces.forEach { it.bitmap.recycle() }
      throw e
    }
    return Pieces(pieces, whole.width, whole.height)
  }

  private class PiecesResource(private val pieces: Pieces) : Resource<Drawable> {
    override fun getResourceClass() = Drawable::class.java

    // Each view gets its own drawable, because a drawable belongs to one view at a time.
    override fun get(): Drawable = PiecesDrawable(pieces)

    override fun getSize() = pieces.list.sumOf { it.bitmap.allocationByteCount }

    override fun recycle() = pieces.list.forEach { it.bitmap.recycle() }
  }

  private class PiecesDrawable(private val pieces: Pieces) : Drawable() {
    private val paint = Paint(Paint.FILTER_BITMAP_FLAG)

    override fun getIntrinsicWidth() = pieces.width

    override fun getIntrinsicHeight() = pieces.height

    override fun draw(canvas: Canvas) {
      val bounds = bounds
      val saved = canvas.save()
      canvas.translate(bounds.left.toFloat(), bounds.top.toFloat())
      canvas.scale(bounds.width() / pieces.width.toFloat(), bounds.height() / pieces.height.toFloat())
      for (piece in pieces.list) {
        if (!piece.bitmap.isRecycled) canvas.drawBitmap(piece.bitmap, piece.visible, piece.place, paint)
      }
      canvas.restoreToCount(saved)
    }

    override fun setAlpha(alpha: Int) {
      paint.alpha = alpha
      invalidateSelf()
    }

    override fun setColorFilter(filter: ColorFilter?) {
      paint.colorFilter = filter
      invalidateSelf()
    }

    @Deprecated("Android no longer uses this")
    override fun getOpacity() = PixelFormat.TRANSLUCENT
  }
}
`;

/** Adds the picture decoder for the "Performance" setting. It does nothing while that is off. */
module.exports = function withAndroidPerformanceMode(config) {
  config = withMainApplication(config, (mod) => {
    const contents = mod.modResults.contents.replace(/\r\n/g, '\n');
    const install = `    ${CLASS_NAME}.install(this)\n`;
    if (contents.includes(install)) return mod;
    const onCreate = '  override fun onCreate() {\n    super.onCreate()\n';
    if (!contents.includes(onCreate)) {
      throw new Error('MainApplication.onCreate not found: the Performance setting would do nothing');
    }
    mod.modResults.contents = contents.replace(onCreate, onCreate + install);
    return mod;
  });
  return withDangerousMod(config, [
    'android',
    (mod) => {
      const packageName = AndroidConfig.Package.getPackage(mod);
      const dir = path.join(
        mod.modRequest.platformProjectRoot,
        'app/src/main/java',
        ...packageName.split('.')
      );
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, `${CLASS_NAME}.kt`), source(packageName));
      return mod;
    },
  ]);
};
