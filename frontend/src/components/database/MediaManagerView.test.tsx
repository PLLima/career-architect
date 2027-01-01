import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { StudioApiClient } from '../../api/client';
import type { ManagedMediaAsset } from '../../api/profileTypes';
import { chooseOption } from '../../test/selectMenu';
import { MediaManagerView } from './MediaManagerView';

const SAMPLE_ASSETS: ManagedMediaAsset[] = [
  {
    local_filename: 'ProfilePhoto.jpg',
    cloudinary_name: 'profile-photo-default',
    asset_format: 'jpg',
    cached_locally: true,
    local_bytes: 136_010,
    cloudinary_bytes: 9_816_517,
    width: 3000,
    height: 4000,
    uploaded_at: '2026-12-01T10:00:00Z',
    cloudinary_url:
      'https://res.cloudinary.com/demo/image/upload/profile-photo-default.jpg',
  },
  {
    local_filename: 'ProfilePhoto_light.jpg',
    cloudinary_name: 'profile-photo-default-light',
    asset_format: 'jpg',
    cached_locally: true,
    local_bytes: 34_000,
    cloudinary_url:
      'https://res.cloudinary.com/demo/image/upload/profile-photo-default-light.jpg',
  },
  {
    local_filename: 'Signature.pdf',
    cloudinary_name: 'signature',
    asset_format: 'pdf',
    cached_locally: false,
    local_bytes: null,
    cloudinary_bytes: 10_448,
    cloudinary_url:
      'https://res.cloudinary.com/demo/image/upload/signature.pdf',
  },
];

describe('MediaManagerView', () => {
  it('displays managed assets, uploads dual profile photo & signature, and syncs from the cloud', async () => {
    const user = userEvent.setup();
    const api = new StudioApiClient('http://127.0.0.1:8000');
    vi.spyOn(api, 'fetchMediaAssets').mockResolvedValue({
      cloudinary_configured: true,
      assets: SAMPLE_ASSETS,
    });
    const photoSpy = vi.spyOn(api, 'uploadProfilePhoto').mockResolvedValue({
      uploaded_to_cloudinary: true,
      original_bytes: 250_000,
      default_bytes: 90_000,
      light_bytes: 30_000,
      profile_picture_url:
        'https://res.cloudinary.com/demo/image/upload/profile-photo-default.jpg',
      assets: SAMPLE_ASSETS,
    });
    const sigSpy = vi.spyOn(api, 'uploadSignature').mockResolvedValue({
      uploaded_to_cloudinary: true,
      bytes_written: 12_400,
      signature_url:
        'https://res.cloudinary.com/demo/image/upload/signature.pdf',
      assets: SAMPLE_ASSETS.map((a) =>
        a.local_filename === 'Signature.pdf'
          ? { ...a, cached_locally: true, local_bytes: 12_400 }
          : a,
      ),
    });
    const syncSpy = vi.spyOn(api, 'syncMediaAssets').mockResolvedValue({
      synced_files: ['ProfilePhoto.jpg', 'ProfilePhoto_light.jpg'],
      assets: SAMPLE_ASSETS,
    });

    const onPhotoUpdated = vi.fn();
    render(
      <MediaManagerView api={api} onProfilePhotoUpdated={onPhotoUpdated} />,
    );

    await screen.findByText('Profile Photo (High-Res)');
    expect(screen.getByText('No preview yet')).toBeInTheDocument();
    // The subtitle explains the feature without storage folders or EXIF jargon.
    expect(screen.getByText(/Your profile photo and handwritten signature/i)).toBeInTheDocument();
    expect(screen.queryByText(/portfolio\/images\/profile|EXIF/)).not.toBeInTheDocument();
    // Only the cloud size is shown, never the local cache.
    expect(screen.getByTitle('9,816,517 bytes')).toHaveTextContent('9.82 MB');
    expect(screen.getByText('3000 × 4000 px')).toBeInTheDocument();
    expect(screen.getByText('Uploaded Dec 1, 2026')).toBeInTheDocument();
    expect(screen.queryByText(/136\.0 kB|34\.0 kB|cache/i)).not.toBeInTheDocument();

    // Upload profile photo
    const photoInput = screen.getByLabelText(/Upload profile photo file/i);
    const photoFile = new File([new Uint8Array([0xff, 0xd8, 0xff])], 'me.jpg', {
      type: 'image/jpeg',
    });
    fireEvent.change(photoInput, { target: { files: [photoFile] } });

    await screen.findByText(/Saved the photo without its camera and location data/);
    expect(photoSpy).toHaveBeenCalledTimes(1);
    expect(onPhotoUpdated).toHaveBeenCalledTimes(1);

    // Upload signature
    const sigInput = screen.getByLabelText(/Upload signature file/i);
    const sigFile = new File([new Uint8Array([0x25, 0x50, 0x44, 0x46])], 'sig.pdf', {
      type: 'application/pdf',
    });
    fireEvent.change(sigInput, { target: { files: [sigFile] } });

    await screen.findByText(/Saved the signature/i);
    expect(sigSpy).toHaveBeenCalledTimes(1);

    // Sync from the cloud
    await user.click(
      screen.getByRole('button', { name: /Sync from Cloud/i }),
    );
    await screen.findByText(/Downloaded 2 media files from the cloud/i);
    expect(syncSpy).toHaveBeenCalledTimes(1);
  });

  it('enlarges a picture in the app and links out only through its Open button', async () => {
    const user = userEvent.setup();
    const api = new StudioApiClient('http://127.0.0.1:8000');
    vi.spyOn(api, 'fetchMediaAssets').mockResolvedValue({
      cloudinary_configured: true,
      assets: [
        ...SAMPLE_ASSETS.slice(0, 2),
        { ...SAMPLE_ASSETS[2], cached_locally: true },
        {
          ...SAMPLE_ASSETS[0],
          local_filename: 'Banner.png',
          cloudinary_name: 'banner',
          asset_format: 'png',
          cached_locally: false,
          uploaded_at: 'unknown',
          cloudinary_url: 'https://res.cloudinary.com/demo/image/upload/banner.png',
        },
        { ...SAMPLE_ASSETS[1], local_filename: 'New.png', cloudinary_name: 'new', cloudinary_url: '' },
      ],
    });
    render(<MediaManagerView api={api} />);

    await user.click(
      await screen.findByRole('button', { name: 'Enlarge Profile Photo (High-Res)' }),
    );
    const dialog = screen.getByRole('dialog', { name: 'Profile Photo (High-Res)' });
    expect(within(dialog).getByAltText('Profile Photo (High-Res)')).toHaveAttribute(
      'src',
      expect.stringContaining('/api/media/local/ProfilePhoto.jpg'),
    );
    expect(within(dialog).queryByRole('link')).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    expect(
      screen.getByRole('link', { name: 'Open Image: Profile Photo (High-Res)' }),
    ).toHaveAttribute('href', SAMPLE_ASSETS[0].cloudinary_url);
    expect(screen.getByRole('link', { name: 'Open PDF: Handwritten Signature' })).toHaveAttribute(
      'href',
      SAMPLE_ASSETS[2].cloudinary_url,
    );
    expect(screen.queryByRole('button', { name: /Copy/ })).not.toBeInTheDocument();
    expect(screen.getByText('Not in the cloud')).toBeInTheDocument();
    // Before the first sync, the cloud image is the preview.
    expect(
      screen.getByRole('button', { name: 'Enlarge banner' }).querySelector('img'),
    ).toHaveAttribute('src', 'https://res.cloudinary.com/demo/image/upload/banner.png');
  });

  it('searches, filters and sorts the media files', async () => {
    const user = userEvent.setup();
    const api = new StudioApiClient('http://127.0.0.1:8000');
    vi.spyOn(api, 'fetchMediaAssets').mockResolvedValue({
      cloudinary_configured: false,
      assets: SAMPLE_ASSETS,
    });
    render(<MediaManagerView api={api} />);
    const names = () => screen.getAllByRole('heading', { level: 4 }).map((h) => h.textContent);

    await screen.findByText('Showing 3 of 3 media files');
    expect(screen.getByRole('heading', { name: 'Files (3)' })).toBeInTheDocument();
    expect(names()[0]).toBe('Handwritten Signature');
    for (const [sort, first] of [
      ['Cloud size', 'Profile Photo (High-Res)'],
      ['Resolution', 'Profile Photo (High-Res)'],
      ['Last uploaded', 'Profile Photo (High-Res)'],
      ['Name', 'Handwritten Signature'],
    ]) {
      chooseOption(screen.getByLabelText('Sort by'), sort);
      expect(names()[0]).toBe(first);
    }

    chooseOption(screen.getByLabelText('Type'), 'Photo');
    expect(screen.getByText('Showing 2 of 3 media files')).toBeInTheDocument();
    chooseOption(screen.getByLabelText('Cloud copy'), 'Not in the cloud');
    expect(names()).toEqual(['Profile Photo (Light / ATS)']);
    await user.type(screen.getByLabelText('Search'), 'cover');
    expect(screen.getByText('No media files match the current filters.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(names()).toHaveLength(3);
    chooseOption(screen.getByLabelText('Used in'), 'Cover letters');
    chooseOption(screen.getByLabelText('Format'), 'PDF');
    expect(names()).toEqual(['Handwritten Signature']);
  });

  it('downloads one media file or all the files shown', async () => {
    const api = new StudioApiClient('http://127.0.0.1:8000');
    vi.spyOn(api, 'fetchMediaAssets').mockResolvedValue({
      cloudinary_configured: false,
      assets: SAMPLE_ASSETS,
    });
    const invoke = vi.fn().mockResolvedValue('/home/ada/Pictures');
    (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = { invoke };
    const saveSpy = vi.spyOn(api, 'saveMediaToFolder').mockImplementation(async (payload) => ({
      destination_dir: '/home/ada/Pictures',
      saved_files: payload.filenames,
      count: payload.filenames.length,
    }));
    try {
      render(<MediaManagerView api={api} />);
      await screen.findByText('Showing 3 of 3 media files');
      // Without the cloud, only the copies on this computer can be downloaded.
      expect(
        screen.queryByRole('button', { name: 'Download Handwritten Signature' }),
      ).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Download Profile Photo (High-Res)' }));
      expect(await screen.findByText('Saved ProfilePhoto.jpg to /home/ada/Pictures.')).toBeInTheDocument();
      expect(saveSpy).toHaveBeenLastCalledWith({
        filenames: ['ProfilePhoto.jpg'],
        destination_dir: '/home/ada/Pictures',
      });

      chooseOption(screen.getByLabelText('Type'), 'Photo');
      fireEvent.click(screen.getByRole('button', { name: 'Download all shown (2)' }));
      expect(await screen.findByText('Saved 2 files to /home/ada/Pictures.')).toBeInTheDocument();
      expect(saveSpy).toHaveBeenLastCalledWith({
        // In the order shown.
        filenames: ['ProfilePhoto.jpg', 'ProfilePhoto_light.jpg'],
        destination_dir: '/home/ada/Pictures',
      });
    } finally {
      delete (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
    }
  });

  it('asks before deleting a media file, removes it on confirmation, and keeps it on cancel or error', async () => {
    const user = userEvent.setup();
    const api = new StudioApiClient('http://127.0.0.1:8000');
    const withoutHighRes = SAMPLE_ASSETS.map((a) =>
      a.local_filename === 'ProfilePhoto.jpg'
        ? {
            ...a,
            cached_locally: false,
            local_bytes: null,
            cloudinary_bytes: null,
            cloudinary_url: '',
            width: null,
            height: null,
            uploaded_at: '',
          }
        : a,
    );
    const withoutSig = withoutHighRes.map((a) =>
      a.local_filename === 'Signature.pdf'
        ? { ...a, cloudinary_bytes: null, cloudinary_url: '' }
        : a,
    );
    const withoutLight = withoutSig.map((a) =>
      a.local_filename === 'ProfilePhoto_light.jpg'
        ? { ...a, cached_locally: false, local_bytes: null, cloudinary_url: '' }
        : a,
    );

    vi.spyOn(api, 'fetchMediaAssets').mockResolvedValue({
      cloudinary_configured: true,
      assets: [
        ...SAMPLE_ASSETS,
        {
          local_filename: 'Extra.png',
          cloudinary_name: 'extra',
          asset_format: 'png',
          cached_locally: true,
          local_bytes: 120,
          cloudinary_bytes: null,
          cloudinary_url: '',
        },
      ],
    });
    const deleteSpy = vi
      .spyOn(api, 'deleteMediaAsset')
      .mockRejectedValueOnce(new Error('Could not delete this file from the cloud.'))
      .mockResolvedValueOnce({
        filename: 'ProfilePhoto.jpg',
        deleted_local: true,
        deleted_cloud: true,
        assets: withoutHighRes,
      })
      .mockResolvedValueOnce({
        filename: 'Signature.pdf',
        deleted_local: false,
        deleted_cloud: true,
        assets: withoutSig,
      })
      .mockResolvedValueOnce({
        filename: 'ProfilePhoto_light.jpg',
        deleted_local: true,
        deleted_cloud: false,
        assets: withoutLight,
      });

    const onPhotoRemoved = vi.fn();
    render(<MediaManagerView api={api} onProfilePhotoRemoved={onPhotoRemoved} />);

    // 1. Cancel keeps the file and gives focus back to the Delete button.
    const deleteHighRes = await screen.findByRole('button', {
      name: 'Delete Profile Photo (High-Res)',
    });
    deleteHighRes.focus();
    await user.click(deleteHighRes);
    const firstDialog = screen.getByRole('alertdialog', {
      name: 'Delete Profile Photo (High-Res)?',
    });
    expect(firstDialog).toHaveTextContent(
      /from this computer and from the cloud for good\. Later Master CVs/,
    );
    await user.click(within(firstDialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(deleteHighRes).toHaveFocus();
    expect(deleteSpy).not.toHaveBeenCalled();

    // 2. Failure keeps the dialog open with the error message and leaves the file intact.
    await user.click(deleteHighRes);
    await user.click(screen.getByRole('button', { name: 'Delete Photo' }));
    expect(await within(screen.getByRole('alertdialog')).findByRole('alert')).toHaveTextContent(
      'Could not delete this file from the cloud.',
    );
    expect(onPhotoRemoved).not.toHaveBeenCalled();

    // 3. Retrying deletes both copies, moves focus to the heading, and notifies the parent.
    await user.click(screen.getByRole('button', { name: 'Delete Photo' }));
    await screen.findByText('Deleted Profile Photo (High-Res) from this computer and the cloud.');
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Delete Profile Photo (High-Res)' }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Visual Media Manager' })).toHaveFocus();
    expect(onPhotoRemoved).toHaveBeenCalledTimes(1);

    // 4. Deleting a cloud-only signature reports cloud deletion and does not trigger photo callback.
    await user.click(screen.getByRole('button', { name: 'Delete Handwritten Signature' }));
    const sigDialog = screen.getByRole('alertdialog', { name: 'Delete Handwritten Signature?' });
    expect(sigDialog).toHaveTextContent(/deleted from the cloud for good\. Later cover letters/);
    await user.click(within(sigDialog).getByRole('button', { name: 'Delete Signature' }));
    await screen.findByText('Deleted Handwritten Signature from the cloud.');
    expect(onPhotoRemoved).toHaveBeenCalledTimes(1);

    // 5. Deleting a light photo triggers photo callback and names the high-res photo in the dialog.
    await user.click(screen.getByRole('button', { name: 'Delete Profile Photo (Light / ATS)' }));
    const lightDialog = screen.getByRole('alertdialog', {
      name: 'Delete Profile Photo (Light / ATS)?',
    });
    expect(lightDialog).toHaveTextContent(/The high-res profile photo stays unless you delete it too/);
    await user.click(within(lightDialog).getByRole('button', { name: 'Delete Photo' }));
    await screen.findByText('Deleted Profile Photo (Light / ATS) from this computer.');
    expect(onPhotoRemoved).toHaveBeenCalledTimes(2);
  });

  it('shows local-only copy and fallback label for an unknown local-only media file', async () => {
    const user = userEvent.setup();
    const api = new StudioApiClient('http://127.0.0.1:8000');
    vi.spyOn(api, 'fetchMediaAssets').mockResolvedValue({
      cloudinary_configured: false,
      assets: [
        {
          local_filename: 'Extra.png',
          cloudinary_name: 'extra',
          asset_format: 'png',
          cached_locally: true,
          local_bytes: 120,
          cloudinary_bytes: null,
          cloudinary_url: '',
        },
        {
          local_filename: 'Signature.pdf',
          cloudinary_name: 'signature',
          asset_format: 'pdf',
          cached_locally: false,
          local_bytes: null,
          cloudinary_bytes: null,
          cloudinary_url: '',
        },
      ],
    });
    render(<MediaManagerView api={api} />);
    await screen.findByRole('heading', { name: 'extra' });
    expect(
      screen.queryByRole('button', { name: 'Delete Handwritten Signature' }),
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Delete extra' }));
    const dialog = screen.getByRole('alertdialog', { name: 'Delete extra?' });
    expect(dialog).toHaveTextContent(/from this computer for good\. Later documents leave it out/);
    expect(within(dialog).getByRole('button', { name: 'Delete File' })).toBeInTheDocument();
  });

  it('surfaces fetch and upload errors cleanly', async () => {
    const api = new StudioApiClient('http://127.0.0.1:8000');
    vi.spyOn(api, 'fetchMediaAssets').mockRejectedValueOnce(
      new Error('Media endpoint unreachable'),
    );
    render(<MediaManagerView api={api} />);
    await screen.findByText(/Media endpoint unreachable/i);
  });
});
