<template>
  <div class="w-52 h-52">
    <UFileUpload
      v-model="selectedFile"
      icon="i-lucide-image"
      color="neutral"
      highlight
      :label="$t('images.from_local')"
      description="PNG, JPG, WebP, GIF (max 1.5 MB)"
      accept="image/png,image/jpeg,image/webp,image/gif"
      :preview="false"
      class="size-full duration-150 hover:-translate-y-2 hover:drop-shadow-xl"
      :ui="{
        base: 'hover:bg-default',
        avatar: 'size-10',
      }"
      @change="onFilesSelected"
    />
  </div>
</template>

<script lang="ts" setup>
const emit = defineEmits<{
  (e: 'uploaded'): void
}>()

const toast = useAppToast()
const rawToast = useToast()

const selectedFile = ref<File | null>(null)

const onFilesSelected = async () => {
  const file = selectedFile.value
  if (!file) return

  try {
    await saveImage(file.name, file, file.type, file.size)
    toast.uploadImage(file.name)
    emit('uploaded')
  }
  catch (err: unknown) {
    const message = err && typeof err === 'object' && 'statusMessage' in err
      ? String((err as { statusMessage?: string }).statusMessage || 'Upload failed')
      : 'Image upload failed (max 1.5 MB, PNG/JPG/WebP/GIF only)'
    rawToast.add({ description: message, color: 'error' })
  }
  finally {
    selectedFile.value = null
  }
}
</script>
